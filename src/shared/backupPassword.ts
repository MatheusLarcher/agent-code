/**
 * Senha do backup — a mesma coisa que a frase-senha do cofre (uma senha só).
 * Com ela o backup sai cifrado (`….zip.acenc`) e o cofre vai embrulhado para o
 * banco. Aqui só o contrato do IPC; a regra mora em `main/memory/memoryRuntime.ts`.
 */

export const BACKUP_PASSWORD_MIN_CHARS = 12
/** Teto do que o IPC aceita: senha é texto curto, não um arquivo colado por engano. */
export const BACKUP_PASSWORD_MAX_CHARS = 1024

export interface BackupPasswordStatus {
  /** Este PC tem a senha (guardada cifrada pelo sistema): o backup sai cifrado sem perguntar. */
  set: boolean
  /** O sistema consegue guardar a senha neste PC. Sem isso não dá para defini-la e o backup sai sem cifra. */
  canStore: boolean
  /** O banco em uso é a nuvem. */
  cloud: boolean
  /** As chaves do cofre no banco estão protegidas por uma senha que este PC ainda não tem. */
  pendingRestore: boolean
}

/** `error` já é a frase que a tela mostra. */
export type BackupPasswordResult = { ok: true } | { ok: false; error: string }

export interface BackupPasswordChangeRequest {
  current: string
  next: string
}
