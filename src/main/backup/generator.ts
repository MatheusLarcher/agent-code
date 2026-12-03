import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { PostgresConnectionDraft } from '../../shared/ipc'
import { PgToolAbortedError, type PgToolRunner } from '../persistence/backup/pgTools'
import { collectArchive, groupsOfArchive, unclassifiedInRoots, type BackupSources } from './collect'
import { collectKeys, type SecretCodec } from './collectKeys'
import { dumpArchive, type ArchiveDumper } from './dumpArchive'
import { BackupError, cancelled } from './errors'
import { BACKUP_ARCHIVES, type BackupArchive, type BackupGroup, type BackupItemType } from './inventory'
import {
  BACKUP_FORMAT_VERSION,
  BACKUP_KIND,
  DATABASE_DUMP_PATH,
  MANIFEST_PATH,
  README_PATH,
  computeContentHash,
  serializeManifest,
  type BackupManifest,
  type BackupManifestItem
} from './manifest'
import { readmeText } from './readme'
import { ZipWriter, type ZipEntryInfo } from './zipWriter'

/**
 * Gera os dois arquivos de um backup — `conversas` e `restante` — como zips
 * comuns numa pasta temporária do disco local. Levar os arquivos ao destino,
 * dar nome, cifrar e aplicar a retenção é de quem chama.
 *
 * Cada arquivo funciona sozinho: tem o próprio dump (esquema inteiro + os dados
 * das tabelas dele), as próprias chaves e o próprio manifesto.
 */

export type { BackupSources } from './collect'
export type { SecretCodec } from './collectKeys'

export interface BackupGeneratorDeps {
  sources(): BackupSources
  /** O lado do banco em uso; `null` = sem PostgreSQL pronto. */
  database(): Promise<{ draft: PostgresConnectionDraft } | null>
  binDir(): string
  /** O texto cru guardado numa chave de configuração (kvFacade); `null` = ausente. */
  readKey(key: string): Promise<string | null>
  secrets: SecretCodec
  appVersion: string
  machine: string
  installationId(): string
  /** Onde os zips são montados (disco local); só depois alguém os leva ao destino. */
  tempDir(): string
  log(line: string): void
  run?: PgToolRunner
  now?: () => number
  /** O dump de um arquivo; o padrão é o pg_dump de verdade (os testes sem Postgres injetam outro). */
  dump?: ArchiveDumper
}

export interface GeneratedArchive {
  archive: BackupArchive
  /** O zip pronto, em `tempDir`. */
  file: string
  manifest: BackupManifest
  sizeBytes: number
}

const mb = (bytes: number): string => (bytes / 1048576).toFixed(1)

/** Arquivo que não abriu para leitura (sumiu, travado, sem permissão): pula e avisa, não derruba o backup. */
const isReadFailure = (error: unknown): boolean =>
  !(error instanceof BackupError) && typeof (error as NodeJS.ErrnoException | null)?.code === 'string'

interface Run {
  deps: BackupGeneratorDeps
  sources: BackupSources
  draft: PostgresConnectionDraft
  backupId: string
  createdAt: string
  /** Avisos que valem para os dois arquivos (itens sem classificação nas raízes). */
  avisos: string[]
  signal?: AbortSignal
  /** Tudo o que esta geração criou em `tempDir`, para apagar se ela não terminar. */
  created: string[]
}

async function buildArchive(run: Run, archive: BackupArchive): Promise<GeneratedArchive> {
  const { deps, signal } = run
  const base = join(deps.tempDir(), `backup-${run.backupId}-${archive}`)
  const dumpFile = `${base}.dump`
  const zipFile = `${base}.zip`
  run.created.push(dumpFile, zipFile)
  const groups = groupsOfArchive(archive)
  const avisos = [...run.avisos]
  const items: BackupManifestItem[] = []
  const item = (type: BackupItemType, group: BackupGroup, entry: ZipEntryInfo): void => {
    items.push({ type, group, path: entry.path, size: entry.size, sha256: entry.sha256 })
  }

  const dump = await (deps.dump ?? dumpArchive)({ draft: run.draft, binDir: deps.binDir(), archive, file: dumpFile, signal, run: deps.run })
  avisos.push(...dump.avisos)
  signal?.throwIfAborted()
  const writer = new ZipWriter(zipFile, signal)
  try {
    writer.addBuffer(readmeText(archive, { createdAt: run.createdAt, machine: deps.machine, appVersion: deps.appVersion }), README_PATH)
    // O dump já é comprimido pelo pg_dump: comprimir de novo só gasta tempo.
    item('banco', groups[0], await writer.addFile(dumpFile, DATABASE_DUMP_PATH, { compress: false }))
    for (const group of groups) {
      const keys = await collectKeys(group, deps.readKey, deps.secrets)
      avisos.push(...keys.avisos)
      item('chaves', group, writer.addBuffer(keys.data, `chaves/${group}.json`))
    }
    const collected = await collectArchive(archive, run.sources)
    avisos.push(...collected.avisos)
    for (const buffer of collected.buffers) item(buffer.type, buffer.group, writer.addBuffer(buffer.data, buffer.zip))
    for (const file of collected.files) {
      signal?.throwIfAborted()
      try {
        item(file.type, file.group, await writer.addFile(file.abs, file.zip))
      } catch (error) {
        if (writer.failed || !isReadFailure(error)) throw error
        avisos.push(`Arquivo que não pôde ser lido e ficou de fora: ${file.zip}`)
      }
    }
    const database = {
      path: DATABASE_DUMP_PATH,
      serverVersion: dump.serverVersion,
      schemaVersion: dump.schemaVersion,
      tables: dump.tables,
      contentHash: dump.contentHash
    }
    const manifest: BackupManifest = {
      kind: BACKUP_KIND,
      formatVersion: BACKUP_FORMAT_VERSION,
      archive,
      backupId: run.backupId,
      appVersion: deps.appVersion,
      createdAt: run.createdAt,
      machine: deps.machine,
      installationId: deps.installationId(),
      groups,
      contentHash: computeContentHash(items, database),
      database,
      items,
      pendencias: collected.pendencias,
      avisos
    }
    writer.addBuffer(serializeManifest(manifest), MANIFEST_PATH)
    const sizeBytes = await writer.finish()
    deps.log(
      `backup: arquivo ${archive} — ${items.length} item(ns), ${mb(sizeBytes)} MB` +
        (avisos.length ? `, ${avisos.length} aviso(s): ${avisos.slice(0, 5).join(' | ')}` : '')
    )
    return { archive, file: zipFile, manifest, sizeBytes }
  } catch (error) {
    await writer.discard()
    throw error
  } finally {
    await rm(dumpFile, { force: true }).catch(() => undefined)
  }
}

/**
 * Gera os arquivos pedidos (por padrão, os dois) com o mesmo `backupId`.
 * Qualquer falha — ou o cancelamento pelo `signal` — apaga tudo o que esta
 * geração criou em `tempDir`; cancelado, rejeita com `BackupError` 'CANCELADO'.
 */
export async function generateBackup(
  deps: BackupGeneratorDeps,
  opts: { archives?: BackupArchive[]; signal?: AbortSignal } = {}
): Promise<GeneratedArchive[]> {
  const { signal } = opts
  const wanted = BACKUP_ARCHIVES.filter((archive) => !opts.archives || opts.archives.includes(archive))
  const created: string[] = []
  try {
    signal?.throwIfAborted()
    const database = await deps.database()
    if (!database) {
      throw new BackupError('SEM_BANCO', 'O banco de dados não está pronto, então o backup não pôde ser feito agora. Tente de novo em instantes.')
    }
    await mkdir(deps.tempDir(), { recursive: true })
    const sources = deps.sources()
    const avisos = await unclassifiedInRoots(sources.roots)
    for (const aviso of avisos) deps.log(`backup: ${aviso}`)
    const run: Run = {
      deps,
      sources,
      draft: database.draft,
      backupId: randomUUID(),
      createdAt: new Date((deps.now ?? Date.now)()).toISOString(),
      avisos,
      signal,
      created
    }
    const done: GeneratedArchive[] = []
    for (const archive of wanted) done.push(await buildArchive(run, archive))
    return done
  } catch (error) {
    await Promise.all(created.map((file) => rm(file, { force: true }).catch(() => undefined)))
    if (signal?.aborted || error instanceof PgToolAbortedError) throw cancelled(error)
    throw error
  }
}
