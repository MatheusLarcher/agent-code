import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { BackupListDto, BackupPendingDto, BackupSetDto, BackupStatusDto, BackupWelcomeDto } from '../../../shared/backup'
import { BACKUP_SNOOZE_MS } from '../../../shared/backup'
import type { PassphraseKey } from '../../memory/vaultPassphrase'
import { normalizeMachine } from '../../persistence/backup/backupFiles'
import { encryptFile, EncryptedBackupError } from '../crypto/encryptedFile'
import { BackupError } from '../errors'
import type { GeneratedArchive } from '../generator'
import type { BackupArchive } from '../inventory'
import { listBackupFiles, moveBackups, probeWritable, removeOrphanPartials, writeBackupFile, type BackupFileOnDisk, type EncryptFn } from './files'
import { backupFileName, safetyFileName, SET_ID, siblingName } from './names'
import { applyRetention, applySafetyRetention } from './retention'
import { retryBusy } from './busyRetry'
import { decideSchedule, FIRST_TICK_MS, realTimers, startTicker, TICK_MS, type ScheduledKind, type Timers } from './schedule'
import { emptyState, loadState, PendingList, saveState, type BackupState } from './state'
import { statusOf } from './statusView'

/**
 * A rotina de backup em arquivo: grava os dois arquivos (conversas e restante)
 * na pasta escolhida — ou na padrão em Documentos —, só regrava o arquivo cujo
 * conteúdo mudou, guarda os 7 mais recentes de cada um, roda sozinha (diário e
 * depois de 30 min de dados parados) e diz à tela como está (faixa de aviso).
 *
 * Sem electron: tudo o que é do app chega pelas deps (index.ts liga).
 */

export type RunKind = ScheduledKind | 'agora'

export interface BackupServiceDeps {
  /** O gerador (generator.ts) com as deps dele já ligadas. */
  generate(opts: { archives?: BackupArchive[]; signal?: AbortSignal }): Promise<GeneratedArchive[]>
  /** A chave da senha do backup guardada neste PC; null = sem senha (arquivo .zip comum). */
  backupKey(): PassphraseKey | null
  passwordStatus(): Promise<{ set: boolean; canStore: boolean }>
  /** `<Documentos>/Agent Code Backups`. */
  defaultDir(): string
  /** Onde ficam os backups de antes de uma restauração (disco local). */
  safetyDir(): string
  /** `<userData>/backup-estado.json`. */
  stateFile(): string
  /** Nome do PC (normalizado aqui). */
  machine: string
  /** Impressão digital dos dados (fingerprint.ts). */
  fingerprint(): Promise<string>
  /** Instalação sem conversa nem memória: mostrar as boas-vindas. */
  isEmptyInstall(): Promise<boolean>
  /** O estado mudou (a tela relê o status). */
  changed(): void
  log(line: string): void
  encrypt?: EncryptFn
  now?: () => number
  timers?: Timers
}

const iso = (at: number): string => new Date(at).toISOString()
const parseTime = (value: string | null): number | null => (value && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null)

/** A frase que a tela mostra quando um backup não dá certo. */
export function backupErrorMessage(error: unknown): string {
  if (error instanceof BackupError || error instanceof EncryptedBackupError) return error.message
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOSPC') return 'Não há espaço livre na pasta do backup.'
  if (code === 'EACCES' || code === 'EPERM') return 'Sem permissão para gravar na pasta do backup.'
  return 'Não foi possível fazer o backup. Tente de novo; se continuar, escolha outra pasta.'
}

const isCancel = (error: unknown): boolean =>
  (error instanceof BackupError && error.code === 'CANCELADO') || (error instanceof EncryptedBackupError && error.code === 'CANCELADO')

export class BackupService {
  private state: BackupState = emptyState()
  private readonly machine: string
  private readonly now: () => number
  private current: { promise: Promise<void>; controller: AbortController; startedAt: string; step: string } | null = null
  private ticker: { stop(): void } | null = null
  private paused = false
  private observed: { fingerprint: string; since: number } | null = null

  constructor(private readonly deps: BackupServiceDeps) {
    this.machine = normalizeMachine(deps.machine)
    this.now = deps.now ?? Date.now
  }

  /** Lê o estado e limpa sobras de gravações interrompidas. Nunca lança. */
  async init(): Promise<void> {
    this.state = await loadState(this.deps.stateFile(), this.deps.log)
    for (const dir of [this.deps.defaultDir(), this.state.chosenDir, this.deps.safetyDir()]) {
      if (!dir) continue
      const removed = await removeOrphanPartials(dir).catch(() => 0)
      if (removed) this.deps.log(`backup: ${removed} sobra(s) de gravação interrompida apagada(s) em ${dir}`)
    }
  }

  /** Liga a rotina automática. */
  start(): void {
    if (this.ticker) return
    this.ticker = startTicker({ timers: this.deps.timers ?? realTimers, firstMs: FIRST_TICK_MS, everyMs: TICK_MS, onTick: async () => void (await this.tick()) })
  }

  dispose(): void {
    this.ticker?.stop()
    this.ticker = null
    this.current?.controller.abort()
  }

  /** Uma conferência da rotina (o ticker chama; os testes também). */
  async tick(): Promise<RunKind | null> {
    if (this.paused) return null
    const now = this.now()
    const fingerprint = await this.deps.fingerprint().catch(() => null)
    if (fingerprint !== null && fingerprint !== this.observed?.fingerprint) this.observed = { fingerprint, since: now }
    const kind = decideSchedule({
      now,
      running: this.current !== null,
      lastSuccessAt: parseTime(this.state.lastSuccessAt),
      lastFailureAt: this.state.lastError ? parseTime(this.state.lastError.at) : null,
      fingerprint,
      fingerprintSince: this.observed?.since ?? null,
      lastBackupFingerprint: this.state.lastFingerprint,
      lastIdleBackupAt: parseTime(this.state.lastIdleBackupAt)
    })
    if (!kind) return null
    await this.run(kind).catch(() => undefined)
    return kind
  }

  /** "Fazer backup agora": ignora os intervalos. Rejeita com a frase para a tela. */
  runNow(): Promise<void> {
    return this.run('agora')
  }

  /** Um backup por vez: quem chama durante outro recebe a mesma promessa. */
  run(kind: RunKind): Promise<void> {
    if (this.current) return this.current.promise
    const controller = new AbortController()
    const startedAt = iso(this.now())
    const entry = { controller, startedAt, step: 'Preparando', promise: Promise.resolve() }
    entry.promise = this.execute(kind, controller.signal, (step) => {
      entry.step = step
      this.deps.changed()
    }).finally(() => {
      this.current = null
      this.deps.changed()
    })
    this.current = entry
    this.deps.changed()
    return entry.promise
  }

  /** Aborta o backup em curso e espera ele terminar. */
  async cancelRunning(): Promise<void> {
    const running = this.current
    if (!running) return
    running.controller.abort()
    await running.promise.catch(() => undefined)
  }

  /** A restauração para a rotina (e volta a ligar se falhar). */
  pause(): void {
    this.paused = true
  }

  resume(): void {
    this.paused = false
  }

  /** A pasta onde o backup grava agora; a escolhida inacessível cai na padrão. */
  private async destination(): Promise<{ dir: string; fallback: boolean }> {
    const chosen = this.state.chosenDir
    if (chosen && (await probeWritable(chosen))) {
      if (this.state.fallback) {
        // A escolhida voltou: leva o que ficou na padrão enquanto ela estava fora.
        await moveBackups(this.deps.defaultDir(), chosen).catch((error: unknown) =>
          this.deps.log(`backup: não deu para trazer os backups da pasta padrão (${backupErrorMessage(error)})`)
        )
      }
      return { dir: chosen, fallback: false }
    }
    const dir = this.deps.defaultDir()
    await mkdir(dir, { recursive: true })
    return { dir, fallback: chosen !== null }
  }

  private async execute(kind: RunKind, signal: AbortSignal, step: (text: string) => void): Promise<void> {
    const startedAt = this.now()
    let generated: GeneratedArchive[] = []
    try {
      const target = await this.destination()
      const fingerprint = await this.deps.fingerprint().catch(() => null)
      step('Juntando os dados')
      generated = await this.deps.generate({ signal })
      const key = this.deps.backupKey()
      const encrypted = key !== null
      step('Gravando na pasta do backup')
      const files = { ...this.state.files }
      for (const archive of generated) {
        const before = files[archive.archive]
        const unchanged =
          before &&
          before.contentHash === archive.manifest.contentHash &&
          before.encrypted === encrypted &&
          existsSync(join(target.dir, before.name))
        if (unchanged) continue
        const name = backupFileName(startedAt, this.machine, archive.archive, encrypted)
        const sizeBytes = await writeBackupFile({
          source: archive.file,
          dir: target.dir,
          name,
          key,
          encrypt: this.deps.encrypt ?? encryptFile,
          signal
        })
        // O mesmo dia no outro modo de cifra (a senha mudou hoje) sai: ficaria duplicado.
        await retryBusy(() => rm(join(target.dir, siblingName(name)), { force: true })).catch(() => undefined)
        files[archive.archive] = { name, sizeBytes, at: iso(this.now()), contentHash: archive.manifest.contentHash, encrypted }
      }
      const removed = await applyRetention(target.dir, this.machine)
      if (removed.length) this.deps.log(`backup: ${removed.length} backup(s) antigo(s) apagado(s) (ficam os 7 mais recentes)`)
      const at = iso(this.now())
      this.state = {
        ...this.state,
        files,
        fallback: target.fallback,
        lastSuccessAt: at,
        lastAttemptAt: at,
        lastError: null,
        lastFingerprint: fingerprint,
        lastIdleBackupAt: kind === 'dados-parados' ? at : this.state.lastIdleBackupAt
      }
      this.deps.log(`backup (${kind}): pronto em ${target.dir}${target.fallback ? ' (pasta escolhida inacessível)' : ''}`)
    } catch (error) {
      if (isCancel(error) || signal.aborted) {
        this.deps.log(`backup (${kind}): cancelado`)
      } else {
        const message = backupErrorMessage(error)
        const at = iso(this.now())
        this.state = { ...this.state, lastAttemptAt: at, lastError: { at, message } }
        this.deps.log(`backup (${kind}) falhou: ${error instanceof Error ? error.message : String(error)}`)
      }
      throw error instanceof BackupError || error instanceof EncryptedBackupError ? error : new BackupError('GRAVACAO', backupErrorMessage(error), { cause: error })
    } finally {
      await Promise.all(generated.map((archive) => rm(archive.file, { force: true }).catch(() => undefined)))
      await this.persist()
    }
  }

  /**
   * O backup do estado atual, antes de uma restauração: os dois arquivos numa
   * pasta local, fora da conta dos 7 (guarda os 3 mais recentes). Espera o
   * backup em curso e não conta como backup da rotina.
   */
  async createSafetyBackup(signal?: AbortSignal): Promise<string[]> {
    await this.cancelRunning()
    const dir = this.deps.safetyDir()
    await mkdir(dir, { recursive: true })
    const at = this.now()
    const generated = await this.deps.generate({ signal })
    const key = this.deps.backupKey()
    const written: string[] = []
    try {
      for (const archive of generated) {
        const name = safetyFileName(at, this.machine, archive.archive, key !== null)
        await writeBackupFile({ source: archive.file, dir, name, key, encrypt: this.deps.encrypt ?? encryptFile, signal })
        written.push(join(dir, name))
      }
    } catch (error) {
      await Promise.all(written.map((file) => rm(file, { force: true }).catch(() => undefined)))
      throw error
    } finally {
      await Promise.all(generated.map((archive) => rm(archive.file, { force: true }).catch(() => undefined)))
    }
    await applySafetyRetention(dir).catch(() => undefined)
    this.deps.log(`backup: estado atual salvo antes da restauração em ${dir}`)
    return written
  }

  /** O usuário escolheu a pasta: leva todos os backups para ela e só então troca. */
  async chooseDestination(chosen: string): Promise<string> {
    const dir = resolve(chosen)
    if (!(await probeWritable(dir))) {
      throw new BackupError('ARQUIVO_INVALIDO', 'Não foi possível gravar nessa pasta. Escolha outra.')
    }
    await this.cancelRunning()
    const from = (await this.destination()).dir
    if (resolve(from) !== dir) {
      const report = await moveBackups(from, dir)
      this.deps.log(`backup: pasta trocada; ${report.moved} arquivo(s) levado(s) para a nova${report.kept.length ? `, ${report.kept.length} ficaram (já existiam lá)` : ''}`)
    }
    this.state = { ...this.state, chosenDir: dir, fallback: false, snoozedUntil: null }
    await this.persist()
    this.deps.changed()
    return dir
  }

  async snooze(): Promise<BackupStatusDto> {
    const status = await this.status()
    if (status.notice?.snoozable) {
      this.state = { ...this.state, snoozedUntil: iso(this.now() + BACKUP_SNOOZE_MS) }
      await this.persist()
      this.deps.changed()
    }
    return this.status()
  }

  async status(): Promise<BackupStatusDto> {
    const chosen = this.state.chosenDir
    const destination = chosen && !this.state.fallback ? chosen : this.deps.defaultDir()
    return statusOf({
      state: this.state,
      now: this.now(),
      destination,
      defaultDir: this.deps.defaultDir(),
      running: this.current ? { startedAt: this.current.startedAt, step: this.current.step } : null,
      password: await this.deps.passwordStatus().then(
        ({ set, canStore }) => ({ set, canStore }),
        () => ({ set: false, canStore: false })
      )
    })
  }

  async list(): Promise<BackupListDto> {
    const dir = (await this.status()).destination
    const files = [...(await listBackupFiles(dir)), ...(await listBackupFiles(this.deps.safetyDir()))]
    const sets = new Map<string, BackupSetDto>()
    for (const file of files) {
      const set = sets.get(file.setId) ?? {
        id: file.setId,
        date: file.date,
        machine: file.machine,
        mine: file.machine === this.machine,
        beforeRestore: file.beforeRestore,
        files: [],
        totalBytes: 0
      }
      set.files.push(toFileDto(file))
      set.totalBytes += file.sizeBytes
      sets.set(file.setId, set)
    }
    const ordered = [...sets.values()].sort((a, b) => sortSet(b).localeCompare(sortSet(a)))
    for (const set of ordered) set.files.sort((a, b) => a.archive.localeCompare(b.archive))
    return { dir, sets: ordered, totalBytes: ordered.reduce((sum, set) => sum + set.totalBytes, 0) }
  }

  /** Apaga um conjunto da lista (os arquivos de backup daquele dia e PC). */
  async remove(setId: string): Promise<void> {
    if (!SET_ID.test(setId)) throw new BackupError('ARQUIVO_INVALIDO', 'Backup inválido.')
    const dir = setId.startsWith('antes_') ? this.deps.safetyDir() : (await this.status()).destination
    const files = (await listBackupFiles(dir)).filter((file) => file.setId === setId)
    for (const file of files) await rm(file.path, { force: true })
    this.deps.log(`backup: ${files.length} arquivo(s) apagado(s) pela lista`)
    this.deps.changed()
  }

  async setPending(list: BackupPendingDto[]): Promise<void> {
    this.state = { ...this.state, pending: PendingList.parse(list) }
    await this.persist()
    this.deps.changed()
  }

  async dismissPending(id: string): Promise<BackupStatusDto> {
    this.state = { ...this.state, pending: this.state.pending.filter((item) => item.id !== id) }
    await this.persist()
    this.deps.changed()
    return this.status()
  }

  async welcome(): Promise<BackupWelcomeDto> {
    if (this.state.welcomeDone) return { show: false }
    return { show: await this.deps.isEmptyInstall().catch(() => false) }
  }

  async welcomeDone(): Promise<void> {
    this.state = { ...this.state, welcomeDone: true }
    await this.persist()
  }

  private async persist(): Promise<void> {
    await saveState(this.deps.stateFile(), this.state).catch((error: unknown) =>
      this.deps.log(`backup: não deu para gravar o estado (${error instanceof Error ? error.message : String(error)})`)
    )
  }
}

const sortSet = (set: BackupSetDto): string => `${set.date}_${set.id}`

function toFileDto(file: BackupFileOnDisk): BackupSetDto['files'][number] {
  return {
    path: file.path,
    name: file.name,
    archive: file.archive,
    date: file.date,
    machine: file.machine,
    sizeBytes: file.sizeBytes,
    encrypted: file.encrypted,
    modifiedAt: iso(file.modifiedAt)
  }
}
