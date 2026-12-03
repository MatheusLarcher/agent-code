import { z } from 'zod'
import type { BackupResult } from '../shared/backup'
import { backupErrorMessage, type BackupService } from './backup/service/backupService'

/**
 * A rotina de backup para a tela: situação, fazer agora, escolher a pasta,
 * adiar o aviso, listar e apagar backups, boas-vindas e pendências. A regra
 * está em `backup/service/backupService.ts`; aqui só a fronteira — zod no que
 * chega, e nenhuma falha atravessa o IPC como exceção.
 */

export interface BackupChannels {
  status: string
  runNow: string
  chooseDestination: string
  snooze: string
  list: string
  delete: string
  welcome: string
  welcomeDone: string
  pendingDismiss: string
}

export interface BackupIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  channels: BackupChannels
  service: Pick<
    BackupService,
    'status' | 'runNow' | 'chooseDestination' | 'snooze' | 'list' | 'remove' | 'welcome' | 'welcomeDone' | 'dismissPending'
  >
  /** O seletor de pasta do sistema; null = cancelado. */
  pickFolder(): Promise<string | null>
  log(line: string): void
}

const Id = z.string().min(1).max(200)

async function result<T>(log: (line: string) => void, run: () => Promise<T>): Promise<BackupResult<T>> {
  try {
    const value = await run()
    return (value === undefined ? { ok: true } : { ok: true, value }) as BackupResult<T>
  } catch (error) {
    log(`backup: ${error instanceof Error ? error.message : String(error)}`)
    return { ok: false, error: backupErrorMessage(error) }
  }
}

export function registerBackupIpc({ ipcMain, channels, service, pickFolder, log }: BackupIpcDeps): void {
  ipcMain.handle(channels.status, () => service.status())
  ipcMain.handle(channels.runNow, () => result<void>(log, () => service.runNow()))
  ipcMain.handle(channels.chooseDestination, async () => {
    const dir = await pickFolder()
    if (!dir) return null
    return result<string>(log, () => service.chooseDestination(dir))
  })
  ipcMain.handle(channels.snooze, () => service.snooze())
  ipcMain.handle(channels.list, () => service.list())
  ipcMain.handle(channels.delete, async (_event, setId) => {
    const parsed = Id.safeParse(setId)
    if (!parsed.success) return { ok: false, error: 'Backup inválido.' }
    return result<void>(log, () => service.remove(parsed.data))
  })
  ipcMain.handle(channels.welcome, () => service.welcome())
  ipcMain.handle(channels.welcomeDone, () => service.welcomeDone())
  ipcMain.handle(channels.pendingDismiss, async (_event, id) => {
    const parsed = Id.safeParse(id)
    return parsed.success ? service.dismissPending(parsed.data) : service.status()
  })
}
