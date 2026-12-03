import { BACKUP_DAILY_MS, BACKUP_IDLE_MS, BACKUP_MIN_GAP_MS } from '../../../shared/backup'

/**
 * Quando a rotina roda sozinha. A decisão é uma função pura (testada com
 * relógio falso); o ticker só a chama a cada `TICK_MS`, sem sobreposição.
 *
 * - diário: o último backup bom tem mais de 24 h (ou nunca houve) — roda mesmo
 *   com agentes trabalhando. Depois de uma tentativa que falhou espera
 *   `RETRY_MS` antes de tentar de novo, para não refazer o dump a cada conferência.
 * - dados parados: a impressão digital ficou `BACKUP_IDLE_MS` sem mudar, mudou
 *   desde o último backup bom, e o último deste tipo foi há mais de
 *   `BACKUP_MIN_GAP_MS`.
 */

export const TICK_MS = 5 * 60 * 1000
export const FIRST_TICK_MS = 2 * 60 * 1000
export const RETRY_MS = 30 * 60 * 1000

export type ScheduledKind = 'diario' | 'dados-parados'

export interface ScheduleInput {
  now: number
  running: boolean
  lastSuccessAt: number | null
  /** Última tentativa que falhou (null = a última deu certo ou nunca houve). */
  lastFailureAt: number | null
  fingerprint: string | null
  /** Desde quando a impressão digital está igual. */
  fingerprintSince: number | null
  /** A impressão digital do último backup bom. */
  lastBackupFingerprint: string | null
  lastIdleBackupAt: number | null
}

export function decideSchedule(input: ScheduleInput): ScheduledKind | null {
  if (input.running) return null
  if (input.lastFailureAt !== null && input.now - input.lastFailureAt < RETRY_MS) return null
  if (input.lastSuccessAt === null || input.now - input.lastSuccessAt >= BACKUP_DAILY_MS) return 'diario'
  if (
    input.fingerprint !== null &&
    input.fingerprintSince !== null &&
    input.now - input.fingerprintSince >= BACKUP_IDLE_MS &&
    input.fingerprint !== input.lastBackupFingerprint &&
    (input.lastIdleBackupAt === null || input.now - input.lastIdleBackupAt >= BACKUP_MIN_GAP_MS)
  ) {
    return 'dados-parados'
  }
  return null
}

export interface TimerHandle {
  unref?: () => unknown
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
}

export const realTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
}

/**
 * Chama `onTick` depois de `firstMs` e, ao fim de cada chamada, de novo depois
 * de `everyMs`. Nunca há dois `onTick` ao mesmo tempo; timers com `unref` (não
 * seguram o app aberto). `stop()` desarma.
 */
export function startTicker(opts: {
  timers: Timers
  firstMs: number
  everyMs: number
  onTick: () => Promise<void>
}): { stop(): void } {
  let handle: TimerHandle | null = null
  let stopped = false
  const arm = (ms: number): void => {
    if (stopped) return
    handle = opts.timers.setTimeout(() => {
      handle = null
      void opts
        .onTick()
        .catch(() => undefined)
        .finally(() => arm(opts.everyMs))
    }, ms)
    handle.unref?.()
  }
  arm(opts.firstMs)
  return {
    stop(): void {
      stopped = true
      if (handle) opts.timers.clearTimeout(handle)
      handle = null
    }
  }
}
