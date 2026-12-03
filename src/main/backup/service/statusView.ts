import {
  BACKUP_SNOOZE_LIMIT_MS,
  type BackupArchiveId,
  type BackupHealth,
  type BackupNoticeDto,
  type BackupStatusDto
} from '../../../shared/backup'
import type { BackupState } from './state'

/** Último backup bom mais velho que isto: "atrasado" (o diário tem folga de 2 h). */
export const LATE_MS = 26 * 60 * 60 * 1000

export const NOTICE_TEXT = {
  semDestino:
    'Seus backups ainda ficam só neste computador. Escolha uma pasta do OneDrive ou do Google Drive para não perder nada se o disco falhar.',
  inacessivel:
    'A pasta de backup que você escolheu não está acessível. Os backups estão indo para a pasta Documentos até ela voltar.',
  falhou: 'O último backup não deu certo. Abra Backup e dados para ver o motivo e tentar de novo.',
  atrasado: 'Faz mais de um dia que nenhum backup é feito. Abra Backup e dados para fazer um agora.'
} as const

const time = (iso: string | null): number | null => {
  if (!iso) return null
  const at = Date.parse(iso)
  return Number.isFinite(at) ? at : null
}

export function healthOf(state: BackupState, now: number): BackupHealth {
  if (state.lastError) return 'falhou'
  const success = time(state.lastSuccessAt)
  if (success === null) return 'nunca'
  return now - success > LATE_MS ? 'atrasado' : 'em-dia'
}

export function noticeOf(state: BackupState, health: BackupHealth, now: number): BackupNoticeDto | null {
  const success = time(state.lastSuccessAt)
  const recent = success !== null && now - success < BACKUP_SNOOZE_LIMIT_MS
  let notice: BackupNoticeDto | null = null
  if (state.fallback) notice = { kind: 'destino-inacessivel', message: NOTICE_TEXT.inacessivel, snoozable: recent }
  else if (health === 'falhou' || health === 'atrasado')
    notice = { kind: 'falhando', message: health === 'falhou' ? NOTICE_TEXT.falhou : NOTICE_TEXT.atrasado, snoozable: recent }
  else if (state.chosenDir === null) notice = { kind: 'sem-destino', message: NOTICE_TEXT.semDestino, snoozable: true }
  const snoozedUntil = time(state.snoozedUntil)
  if (notice?.snoozable && snoozedUntil !== null && now < snoozedUntil) return null
  return notice
}

export function statusOf(opts: {
  state: BackupState
  now: number
  destination: string
  defaultDir: string
  running: { startedAt: string; step: string } | null
  password: { set: boolean; canStore: boolean }
}): BackupStatusDto {
  const { state, now } = opts
  const health = healthOf(state, now)
  const lastFiles: BackupStatusDto['lastFiles'] = {}
  for (const archive of ['conversas', 'restante'] as BackupArchiveId[]) {
    const file = state.files[archive]
    if (file) lastFiles[archive] = { name: file.name, sizeBytes: file.sizeBytes, at: file.at }
  }
  return {
    destination: opts.destination,
    usingDefault: opts.destination === opts.defaultDir,
    chosen: state.chosenDir,
    fallback: state.fallback,
    health,
    lastSuccessAt: state.lastSuccessAt,
    lastError: state.lastError,
    lastFiles,
    running: opts.running,
    password: opts.password,
    notice: noticeOf(state, health, now),
    pending: state.pending
  }
}
