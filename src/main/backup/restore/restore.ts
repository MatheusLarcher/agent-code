import { randomUUID } from 'node:crypto'
import { access, constants, rm } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import type { BackupGroupId, BackupPendingDto, BackupRestoreRequestDto, BackupRestoreResultDto } from '../../../shared/backup'
import { BACKUP_GROUP_IDS } from '../../../shared/backup'
import { GROUP_ARCHIVE, tablesOfGroup, type BackupArchive } from '../inventory'
import { DATABASE_DUMP_PATH, type BackupManifest } from '../manifest'
import { extractBackup } from '../zipReader'
import { applyDatabase, dropAuxDatabases, prepareDatabase, type PreparedDatabase } from './database'
import { restoreGroupFiles } from './files'
import { readJournal, removeJournal, undoSwaps, writeJournal, type RestoreJournal } from './journal'
import { restoreGroupKeys, undoKeys } from './keys'
import { closeBackup, openBackup, openErrorOf, pairProblem, type OpenedBackup } from './openArchive'
import { RestoreError, type RecoverDeps, type RestoreDeps, type RestorePhase } from './types'

/**
 * Restaurar um backup, por código e sem IA, na ordem decidida com o usuário:
 *
 *   conferir os arquivos → segurar as gravações → backup do estado atual →
 *   extrair → preparar o banco auxiliar → chaves → pastas → fechar o banco →
 *   copiar o banco numa transação só → reiniciar.
 *
 * Tudo antes da cópia do banco é desfeito numa falha (o diário em
 * `em-curso.json` diz o que voltar), e a cópia do banco é tudo ou nada. Se o
 * app cair no meio, `recoverInterruptedRestore` desfaz na próxima abertura.
 */

const ARCHIVE_LABEL: Record<BackupArchive, string> = { conversas: 'Conversas', restante: 'Restante' }

const CLOUD = 'A restauração só funciona com o banco deste computador. Em Configurações › Backup e dados › Avançado, volte para o banco local e tente de novo.'

function parseRequest(request: BackupRestoreRequestDto): { files: string[]; groups: BackupGroupId[] } {
  const files = [...new Set(request.files.filter((file) => typeof file === 'string' && file.length > 0))]
  const groups = BACKUP_GROUP_IDS.filter((group) => request.groups.includes(group))
  if (!files.length || files.length > 2) throw new RestoreError('Escolha um ou os dois arquivos do mesmo backup.')
  if (!groups.length) throw new RestoreError('Marque pelo menos um grupo para restaurar.')
  return { files, groups }
}

async function onPath(command: string): Promise<boolean> {
  const exe = command.trim().split(/\s+/)[0] ?? ''
  if (!exe) return false
  if (/[\\/]/.test(exe)) return access(exe, constants.X_OK).then(() => true, () => false)
  const exts = process.platform === 'win32' ? (process.env['PATHEXT'] ?? '.EXE;.CMD;.BAT').split(';') : ['']
  for (const dir of (process.env['PATH'] ?? '').split(delimiter).filter(Boolean)) {
    for (const ext of exts) if (await access(join(dir, exe + ext), constants.F_OK).then(() => true, () => false)) return true
  }
  return false
}

/** O que falta instalar: os plugins sempre; o servidor MCP cujo programa não existe aqui. */
async function pendingOf(deps: RestoreDeps, manifest: BackupManifest | undefined): Promise<BackupPendingDto[]> {
  const out: BackupPendingDto[] = []
  for (const item of manifest?.pendencias ?? []) {
    if (item.tipo === 'mcp') {
      if (/^https?:\/\//i.test(item.comando)) continue
      if (await (deps.commandExists ?? onPath)(item.comando)) continue
    } else if (item.tipo !== 'plugin') continue
    out.push({ id: item.id, kind: item.tipo === 'mcp' ? 'mcp' : 'plugin', name: item.nome, origin: item.origem, command: item.comando })
  }
  return out
}

interface RunState {
  opened: OpenedBackup[]
  journal: RestoreJournal | null
  prepared: PreparedDatabase | null
  aux: string[]
  held: boolean
  detached: boolean
  committed: boolean
}

async function rollback(deps: RestoreDeps, state: RunState, draft: Awaited<ReturnType<RestoreDeps['database']>>): Promise<void> {
  if (state.detached) await deps.reopen().catch((error: unknown) => deps.log(`restauração: banco não reabriu: ${String(error)}`))
  if (state.journal) {
    await undoKeys(state.journal, deps.writeKey, deps.log)
    await undoSwaps(state.journal, deps.log)
  }
  if (draft && state.aux.length) await dropAuxDatabases(draft.draft, state.aux, deps.log)
  if (state.held) await Promise.resolve(deps.release()).catch(() => undefined)
  deps.resumeBackupRoutine()
}

export async function restoreBackup(deps: RestoreDeps, request: BackupRestoreRequestDto): Promise<BackupRestoreResultDto> {
  const { files, groups } = parseRequest(request)
  const fail = (phase: RestorePhase): void => deps.failAt?.(phase)
  const state: RunState = { opened: [], journal: null, prepared: null, aux: [], held: false, detached: false, committed: false }
  const workDir = deps.workDir()
  const id = randomUUID().replace(/-/g, '').slice(0, 10)
  const root = join(workDir, id)
  let safetyFiles: string[] = []
  let database: Awaited<ReturnType<RestoreDeps['database']>> = null
  try {
    // 1. Conferir: os arquivos abrem, são do mesmo backup e trazem os grupos marcados.
    for (const file of files) state.opened.push(await openBackup(deps, file, request.password, { verify: true }))
    const manifests = state.opened.map((opened) => opened.manifest)
    const pair = pairProblem(manifests)
    if (pair) throw new RestoreError(pair)
    const byArchive = new Map(state.opened.map((opened) => [opened.manifest.archive, opened]))
    for (const group of groups) {
      if (!byArchive.has(GROUP_ARCHIVE[group])) throw new RestoreError(`Falta o arquivo ${ARCHIVE_LABEL[GROUP_ARCHIVE[group]]} deste backup para restaurar o que foi marcado.`)
    }
    const dumps = [...byArchive.values()]
      .map((opened) => ({ opened, tables: groups.filter((g) => GROUP_ARCHIVE[g] === opened.manifest.archive).flatMap(tablesOfGroup) }))
      .filter((entry) => entry.tables.length > 0)
    for (const { opened } of dumps) if (!opened.manifest.database) throw new RestoreError('Este backup não traz o banco das conversas e não pode ser restaurado.')
    fail('verificar')

    // 2. Segurar: ninguém trabalhando, rotina parada, gravações retidas.
    deps.assertIdle()
    await deps.cancelBackupRoutine()
    if (dumps.length && (await deps.isCloud())) throw new RestoreError(CLOUD)
    database = dumps.length ? await deps.database() : null
    if (dumps.length && !database) throw new RestoreError('O banco deste computador não está pronto. Tente de novo em instantes.')
    await deps.drainAndHold()
    state.held = true

    // 3. O estado atual vira um backup (fica em "antes da restauração").
    safetyFiles = await deps.createSafetyBackup()
    fail('seguranca')

    // 4. Extrair só o que foi marcado (e o banco, se algum grupo tem tabelas).
    const novo = (archive: BackupArchive): string => join(root, 'novo', archive)
    for (const opened of byArchive.values()) {
      const archive = opened.manifest.archive
      await extractBackup(opened.plain, novo(archive), {
        only: (item) => groups.includes(item.group) || (item.path === DATABASE_DUMP_PATH && dumps.some((d) => d.opened === opened))
      })
    }
    fail('extrair')

    // 5. Banco auxiliar: tudo pronto antes de mexer no que é do usuário.
    if (database) {
      state.prepared = await prepareDatabase(
        {
          draft: database.draft,
          binDir: deps.binDir(),
          dumps: dumps.map(({ opened, tables }) => ({ archive: opened.manifest.archive, file: join(novo(opened.manifest.archive), DATABASE_DUMP_PATH), tables })),
          installationId: deps.installationId(),
          sourceInstallationId: dumps[0].opened.manifest.installationId,
          appVersion: deps.appVersion,
          root,
          id,
          log: deps.log
        },
        async (name) => void state.aux.push(name)
      )
    }
    fail('banco-auxiliar')

    // 6. Chaves e pastas, com diário.
    const journal: RestoreJournal = { id, state: 'em-curso', startedAt: new Date().toISOString(), root, swaps: [], keys: null, aux: state.aux }
    state.journal = journal
    await writeJournal(workDir, journal)
    const pending: BackupPendingDto[] = []
    const sources = deps.sources()
    for (const group of groups) {
      const dir = novo(GROUP_ARCHIVE[group])
      pending.push(
        ...(await restoreGroupKeys({ workDir, journal, readKey: deps.readKey, writeKey: deps.writeKey, encrypt: (text) => deps.secrets.encrypt(text), log: deps.log }, dir, group))
      )
    }
    fail('chaves')
    for (const group of groups) {
      const sameInstallation = byArchive.get(GROUP_ARCHIVE[group])?.manifest.installationId === deps.installationId()
      await restoreGroupFiles({ workDir, journal, sources, novo: novo(GROUP_ARCHIVE[group]), sameInstallation, log: deps.log }, group)
    }
    fail('pastas')

    // 7. Banco: fecha o em uso e copia numa transação só.
    if (state.prepared && database) {
      await deps.detach()
      state.detached = true
      fail('travar')
      let forced = false
      try {
        fail('banco-copia')
      } catch {
        forced = true
      }
      await applyDatabase(
        { draft: database.draft, binDir: deps.binDir(), dumps: [], installationId: deps.installationId(), sourceInstallationId: '', appVersion: deps.appVersion, root, id, log: deps.log },
        state.prepared,
        forced
      )
    }
    state.committed = true
    journal.state = 'concluida'
    await writeJournal(workDir, journal)

    if (groups.includes('extras')) pending.push(...(await pendingOf(deps, byArchive.get('restante')?.manifest)))
    await deps.setPending(pending)
    await deps.afterRestore?.({ groups })
    await finish(deps, workDir, root, database, state)
    deps.log(`restauração concluída: ${groups.join(', ')}`)
    deps.relaunch()
    return {
      message: 'Backup restaurado. O app vai reiniciar para abrir os dados restaurados.',
      safetyFiles,
      pending,
      relaunch: true
    }
  } catch (error) {
    if (state.committed) {
      // O banco já foi gravado: desfazer as pastas deixaria tudo misturado. Segue para o reinício.
      deps.log(`restauração: erro depois da cópia do banco (mantida): ${error instanceof Error ? error.message : String(error)}`)
      deps.relaunch()
      return { message: 'Backup restaurado. O app vai reiniciar.', safetyFiles, pending: [], relaunch: true }
    }
    deps.log(`restauração falhou: ${error instanceof Error ? error.message : String(error)}`)
    await rollback(deps, state, database)
    await removeJournal(workDir).catch(() => undefined)
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
    for (const opened of state.opened) await closeBackup(opened)
    const base = error instanceof RestoreError ? error.message : openErrorOf(error).message
    const where = safetyFiles.length ? ` O estado de antes também foi guardado em: ${safetyFiles[0]}` : ''
    throw new RestoreError(`${base} Nada foi alterado.${where}`, { cause: error })
  }
}

async function finish(deps: RestoreDeps, workDir: string, root: string, database: Awaited<ReturnType<RestoreDeps['database']>>, state: RunState): Promise<void> {
  if (database && state.aux.length) await dropAuxDatabases(database.draft, state.aux, deps.log)
  await removeJournal(workDir).catch(() => undefined)
  await rm(root, { recursive: true, force: true }).catch((error: unknown) => deps.log(`restauração: sobra em ${root}: ${String(error)}`))
  for (const opened of state.opened) await closeBackup(opened)
}

/**
 * Na abertura: uma restauração interrompida antes da cópia do banco é desfeita
 * (o banco não mudou); uma que já gravou o banco só tem a sobra apagada.
 */
export async function recoverInterruptedRestore(deps: RecoverDeps): Promise<'nada' | 'desfeita' | 'concluida'> {
  const workDir = deps.workDir()
  const journal = await readJournal(workDir)
  if (!journal) return 'nada'
  const result = journal.state === 'concluida' ? 'concluida' : 'desfeita'
  if (result === 'desfeita') {
    deps.log('restauração interrompida encontrada: devolvendo o estado de antes')
    await undoKeys(journal, deps.writeKey, deps.log)
    await undoSwaps(journal, deps.log)
  }
  const database = journal.aux.length && deps.database ? await deps.database().catch(() => null) : null
  if (database) await dropAuxDatabases(database.draft, journal.aux, deps.log)
  await removeJournal(workDir)
  await rm(journal.root, { recursive: true, force: true }).catch(() => undefined)
  return result
}
