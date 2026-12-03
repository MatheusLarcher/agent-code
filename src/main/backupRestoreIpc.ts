import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { type BackupInspectionDto, type BackupRestoreResultDto, type BackupResult } from '../shared/backup'
import { inspectBackupFiles } from './backup/restore/inspect'
import { restoreBackup } from './backup/restore/restore'
import { RestoreError, type RestoreDeps } from './backup/restore/types'
import { BACKUP_PREFIX, SAFETY_PREFIX, sortKey, parseBackupName } from './backup/service/names'

/**
 * A restauração para a tela: escolher arquivo (ou pasta), ver o que ele traz e
 * restaurar. A regra está em `backup/restore/`; aqui só a fronteira — zod no
 * que chega e nenhuma falha atravessa o IPC como exceção.
 *
 * O app NÃO procura backups sozinho: só lista a pasta que o usuário apontou.
 */

export interface BackupRestoreChannels {
  pickFiles: string
  inspect: string
  restore: string
}

export interface BackupRestoreIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  channels: BackupRestoreChannels
  /** O seletor do sistema; null = cancelado. */
  pickPaths(kind: 'arquivo' | 'pasta'): Promise<string[] | null>
  /** Monta as dependências da restauração dentro da trava do banco e roda `work`. */
  withRestoreDeps<T>(work: (deps: RestoreDeps) => Promise<T>): Promise<T>
  inspectDeps(): Pick<RestoreDeps, 'workDir' | 'backupKey'>
  log(line: string): void
}

const Kind = z.enum(['arquivo', 'pasta'])
const Path = z.string().min(1).max(4096)
const Files = z.array(Path).min(1).max(2)
const Password = z.string().max(1024).optional()
const Request = z.object({
  files: Files,
  groups: z.array(z.enum(['conversas', 'memorias-cofre', 'extras'])).min(1).max(3),
  password: Password
})

/** Os arquivos de backup de uma pasta, do mais novo para o mais velho. */
export async function backupFilesIn(dir: string): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[])
  const found = names
    .filter((name) => name.startsWith(BACKUP_PREFIX) || name.startsWith(SAFETY_PREFIX))
    .map((name) => ({ name, parsed: parseBackupName(name) }))
    .filter((entry): entry is { name: string; parsed: NonNullable<ReturnType<typeof parseBackupName>> } => entry.parsed !== null)
  const files: string[] = []
  for (const entry of found.sort((a, b) => (sortKey(a.parsed) < sortKey(b.parsed) ? 1 : sortKey(a.parsed) > sortKey(b.parsed) ? -1 : 0))) {
    const path = join(dir, entry.name)
    if ((await stat(path).catch(() => null))?.isFile()) files.push(path)
  }
  return files
}

export function registerBackupRestoreIpc(deps: BackupRestoreIpcDeps): void {
  const { ipcMain, channels } = deps

  ipcMain.handle(channels.pickFiles, async (_event, kind): Promise<string[] | null> => {
    const parsed = Kind.safeParse(kind)
    if (!parsed.success) return null
    const picked = await deps.pickPaths(parsed.data)
    if (!picked?.length) return null
    return parsed.data === 'pasta' ? backupFilesIn(picked[0]) : picked.slice(0, 2)
  })

  ipcMain.handle(channels.inspect, async (_event, files, password): Promise<BackupInspectionDto> => {
    const parsedFiles = Files.safeParse(files)
    const parsedPassword = Password.safeParse(password)
    if (!parsedFiles.success || !parsedPassword.success) return { files: [], needsPassword: false, groups: [] }
    return inspectBackupFiles(deps.inspectDeps(), parsedFiles.data, parsedPassword.data)
  })

  ipcMain.handle(channels.restore, async (_event, request): Promise<BackupResult<BackupRestoreResultDto>> => {
    const parsed = Request.safeParse(request)
    if (!parsed.success) return { ok: false, error: 'Pedido de restauração inválido.' }
    try {
      const value = await deps.withRestoreDeps((restoreDeps) =>
        restoreBackup(restoreDeps, parsed.data)
      )
      return { ok: true, value }
    } catch (error) {
      deps.log(`restauração: ${error instanceof Error ? error.message : String(error)}`)
      if (error instanceof RestoreError) return { ok: false, error: error.message }
      // A guarda de "conversa trabalhando" e a trava do banco já falam com o usuário.
      const message = error instanceof Error && error.message && !/\bat \w|Error:/.test(error.message) ? error.message : ''
      return { ok: false, error: message || 'A restauração não aconteceu. Nada foi alterado.' }
    }
  })
}
