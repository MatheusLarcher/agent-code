import { ENCRYPTED_EXTENSION } from '../crypto/encryptedFile'
import type { BackupArchive } from '../inventory'

/**
 * Os nomes dos arquivos de backup na pasta do usuário. O nome é a única fonte
 * de dia, computador e arquivo (conversas/restante) na listagem: o parse aqui
 * alimenta `BackupFileDto` e decide o que a retenção e a remoção podem tocar.
 *
 *   AgentCode-backup-2026-12-03_MATHEUS-NOTE-conversas.zip[.acenc]
 *   AgentCode-antes-da-restauracao-2026-12-03_0915_MATHEUS-NOTE-restante.zip[.acenc]
 *
 * O computador já vem de `normalizeMachine` (maiúsculas, dígitos e hífen), e o
 * arquivo é minúsculo: o hífen que separa os dois nunca é ambíguo.
 */

export const BACKUP_PREFIX = 'AgentCode-backup-'
export const SAFETY_PREFIX = 'AgentCode-antes-da-restauracao-'
export const PARTIAL_SUFFIX = '.partial'

const MACHINE = '[A-Z0-9](?:[A-Z0-9-]{0,38}[A-Z0-9])?'
const DAY = '\\d{4}-\\d{2}-\\d{2}'
const TAIL = '-(conversas|restante)\\.zip((?:\\.acenc)?)$'
const REGULAR = new RegExp(`^AgentCode-backup-(${DAY})_(${MACHINE})${TAIL}`)
const SAFETY = new RegExp(`^AgentCode-antes-da-restauracao-(${DAY})_(\\d{4})_(${MACHINE})${TAIL}`)

/** Id de um conjunto (mesmo dia e PC): `2026-12-03_PC` ou `antes_2026-12-03_0915_PC`. */
export const SET_ID = new RegExp(`^(?:antes_(${DAY})_(\\d{4})|(${DAY}))_(${MACHINE})$`)

export interface ParsedBackupName {
  name: string
  archive: BackupArchive
  date: string
  /** HHMM — só nos de antes da restauração. */
  time: string | null
  machine: string
  encrypted: boolean
  beforeRestore: boolean
  setId: string
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** Dia local (como o usuário lê): AAAA-MM-DD. */
export function localDay(at: number): string {
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function localTime(at: number): string {
  const date = new Date(at)
  return `${pad(date.getHours())}${pad(date.getMinutes())}`
}

const extension = (encrypted: boolean): string => `.zip${encrypted ? ENCRYPTED_EXTENSION : ''}`

/** `machine` já normalizado. */
export function backupFileName(at: number, machine: string, archive: BackupArchive, encrypted: boolean): string {
  return `${BACKUP_PREFIX}${localDay(at)}_${machine}-${archive}${extension(encrypted)}`
}

export function safetyFileName(at: number, machine: string, archive: BackupArchive, encrypted: boolean): string {
  return `${SAFETY_PREFIX}${localDay(at)}_${localTime(at)}_${machine}-${archive}${extension(encrypted)}`
}

export function parseBackupName(name: string): ParsedBackupName | null {
  const regular = REGULAR.exec(name)
  if (regular) {
    const [, date, machine, archive, enc] = regular
    return { name, archive: archive as BackupArchive, date, time: null, machine, encrypted: enc !== '', beforeRestore: false, setId: `${date}_${machine}` }
  }
  const safety = SAFETY.exec(name)
  if (safety) {
    const [, date, time, machine, archive, enc] = safety
    return {
      name,
      archive: archive as BackupArchive,
      date,
      time,
      machine,
      encrypted: enc !== '',
      beforeRestore: true,
      setId: `antes_${date}_${time}_${machine}`
    }
  }
  return null
}

/** Sobra de uma gravação interrompida (nossa ou da cifra). */
export function isOrphanPartial(name: string): boolean {
  return (name.startsWith(BACKUP_PREFIX) || name.startsWith(SAFETY_PREFIX)) && name.endsWith(PARTIAL_SUFFIX)
}

/** O mesmo arquivo do mesmo dia no outro modo de cifra (`.zip` ↔ `.zip.acenc`). */
export function siblingName(name: string): string {
  return name.endsWith(ENCRYPTED_EXTENSION) ? name.slice(0, -ENCRYPTED_EXTENSION.length) : `${name}${ENCRYPTED_EXTENSION}`
}

/** Chave de ordenação do mais novo para o mais antigo. */
export const sortKey = (parsed: ParsedBackupName): string => `${parsed.date}_${parsed.time ?? '9999'}`
