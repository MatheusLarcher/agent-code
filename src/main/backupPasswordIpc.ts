import { z } from 'zod'
import { BACKUP_PASSWORD_MAX_CHARS, type BackupPasswordResult, type BackupPasswordStatus } from '../shared/backupPassword'
import { backupPasswordStatus, changeBackupPassword, removeBackupPassword, setBackupPassword } from './memory/memoryRuntime'

/**
 * Senha do backup (= frase-senha do cofre) para a tela: situação, definir,
 * trocar e remover. A regra está em `memory/memoryRuntime.ts`; aqui só a
 * fronteira — zod em tudo que chega, e nenhuma falha atravessa o IPC como
 * exceção (a tela mostra `error`, que já é a frase para o usuário).
 *
 * A senha nunca vai para o log: em falha, só a mensagem do erro.
 */

export interface BackupPasswordChannels {
  status: string
  set: string
  change: string
  remove: string
}

export interface BackupPasswordIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  /** Os nomes vêm de `Channels` (shared/ipc.ts), passados por quem registra. */
  channels: BackupPasswordChannels
}

// Sem mínimo aqui: quem diz "precisa de 12 caracteres" é a regra, com a frase certa.
const Password = z.string().min(1).max(BACKUP_PASSWORD_MAX_CHARS)
const ChangeReq = z.strictObject({ current: Password, next: Password })

const INVALID: BackupPasswordResult = { ok: false, error: 'Senha inválida.' }

async function guarded(run: () => Promise<BackupPasswordResult>): Promise<BackupPasswordResult> {
  try {
    return await run()
  } catch (error) {
    console.error(`[backup] senha do backup: ${error instanceof Error ? error.message : String(error)}`)
    return { ok: false, error: 'Não foi possível concluir a operação com a senha do backup. Tente de novo.' }
  }
}

export function registerBackupPasswordIpc({ ipcMain, channels }: BackupPasswordIpcDeps): void {
  ipcMain.handle(channels.status, (): Promise<BackupPasswordStatus> => backupPasswordStatus())
  ipcMain.handle(channels.set, async (_event, password): Promise<BackupPasswordResult> => {
    const parsed = Password.safeParse(password)
    return parsed.success ? guarded(() => setBackupPassword(parsed.data)) : INVALID
  })
  ipcMain.handle(channels.change, async (_event, request): Promise<BackupPasswordResult> => {
    const parsed = ChangeReq.safeParse(request)
    return parsed.success ? guarded(() => changeBackupPassword(parsed.data.current, parsed.data.next)) : INVALID
  })
  ipcMain.handle(channels.remove, async (_event, current): Promise<BackupPasswordResult> => {
    const parsed = Password.safeParse(current)
    return parsed.success ? guarded(() => removeBackupPassword(parsed.data)) : INVALID
  })
}
