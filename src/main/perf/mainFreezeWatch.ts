/**
 * Travadas do PROCESSO PRINCIPAL (o que desenha a janela e recebe o teclado):
 * com ele parado, a janela inteira congela — no Linux até o KDE acha que o app
 * não responde. A tela já registra as travadas dela (renderer/perf/freezeWatch);
 * esta é a metade que faltava.
 *
 * Como funciona:
 * - Sempre: um relógio de 100 ms mede o atraso do loop. Atraso ≥ `MAIN_STALL_MS`
 *   = travada, gravada na hora como linha `principal` no travadas.log (duração e
 *   memória). Custo desprezível.
 * - Só em diagnóstico (`profile: true`, AGENT_CODE_PERFIL_PRINCIPAL=1): `arm(ms)`
 *   liga o perfilador de CPU do V8 UMA vez para a janela pedida; ao fim dela, cada
 *   travada do trecho sai com as funções que ocuparam o processo. Ligar o perfil
 *   custa caro (o V8 registra todo o código carregado: 0,3 s medido, às vezes bem
 *   mais), por isso nunca liga sozinho nem gira no uso normal.
 *
 * Nunca lança: perfilador indisponível vira registro sem pilha.
 */
import { Session } from 'node:inspector'
import { performance } from 'node:perf_hooks'
import { summarizeStall, type CpuProfile, type StallScript } from './mainStallProfile'

export const MAIN_STALL_MS = 250
const TICK_MS = 100
const SAMPLING_US = 5_000

export interface MainFreezeRecord {
  /** Início da travada (epoch ms). */
  at: number
  ms: number
  /** Quem ocupou o processo; ausente quando o perfil não estava ligado. */
  scripts?: StallScript[]
  heapMb: number
  rssMb: number
}

export interface MainFreezeWatch {
  /** Diagnóstico: liga o perfil por `ms` (estende se já estiver ligado). Sem `profile`, não faz nada. */
  arm(ms: number): void
  stop(): void
}

interface Stall {
  from: number
  to: number
  at: number
}

export interface MainFreezeWatchOptions {
  log(record: MainFreezeRecord): void
  /** Liga o perfilador nas janelas de `arm` (diagnóstico). Padrão: desligado. */
  profile?: boolean
  /** Relógio monotônico (ms). */
  now?: () => number
  /** Sessão do inspector; testes injetam uma falsa. */
  session?: () => Pick<Session, 'connect' | 'disconnect' | 'post'>
}

const mb = (bytes: number): number => Math.round(bytes / 104857.6) / 10

export function startMainFreezeWatch(options: MainFreezeWatchOptions): MainFreezeWatch {
  const now = options.now ?? (() => performance.now())
  const makeSession = options.session ?? (() => new Session())
  let session: Pick<Session, 'connect' | 'disconnect' | 'post'> | null = null
  let profiling = false
  let profileStartedAt = 0
  let armedUntil = 0
  let stopped = false
  let endTimer: NodeJS.Timeout | null = null
  const pending: Stall[] = []

  const record = (stall: Stall, scripts?: StallScript[]): void => {
    try {
      const usage = process.memoryUsage()
      options.log({
        at: stall.at,
        ms: Math.round(stall.to - stall.from),
        ...(scripts && scripts.length ? { scripts } : {}),
        heapMb: mb(usage.heapUsed),
        rssMb: mb(usage.rss)
      })
    } catch {
      /* log nunca derruba o app */
    }
  }

  const post = (method: string, params?: Record<string, unknown>, done?: (error: Error | null, result?: unknown) => void): void => {
    try {
      if (!session) throw new Error('sem sessão')
      session.post(method, params ?? {}, (error, result) => done?.(error, result))
    } catch (error) {
      done?.(error as Error)
    }
  }

  const disconnect = (): void => {
    profiling = false
    post('Profiler.disable')
    try {
      session?.disconnect()
    } catch {
      /* já desconectada */
    }
    session = null
  }

  /** Grava as travadas que esperavam o perfil, sem pilha quando ele não veio. */
  const flush = (profile: CpuProfile | null, startedAt: number): void => {
    for (const stall of pending.splice(0)) {
      const covered = profile && stall.from >= startedAt - TICK_MS
      record(stall, covered ? summarizeStall(profile, startedAt, stall.from, stall.to) : undefined)
    }
  }

  /** Fim da janela: para o perfil uma vez, atribui as travadas e solta o inspector. */
  const finish = (): void => {
    if (endTimer) clearTimeout(endTimer)
    endTimer = null
    if (!session) return flush(null, 0)
    const startedAt = profileStartedAt
    if (!profiling) {
      flush(null, 0)
      return disconnect()
    }
    profiling = false
    post('Profiler.stop', undefined, (error, result) => {
      flush(error ? null : ((result as { profile?: CpuProfile } | undefined)?.profile ?? null), startedAt)
      disconnect()
    })
  }

  const scheduleEnd = (): void => {
    if (endTimer) clearTimeout(endTimer)
    endTimer = setTimeout(() => {
      endTimer = null
      if (now() >= armedUntil) finish()
      else scheduleEnd()
    }, Math.max(TICK_MS, armedUntil - now()))
    endTimer.unref?.()
  }

  const arm = (ms: number): void => {
    if (stopped || !options.profile) return
    armedUntil = Math.max(armedUntil, now() + ms)
    scheduleEnd()
    if (session) return
    try {
      session = makeSession()
      session.connect()
    } catch {
      session = null
      return
    }
    post('Profiler.enable', undefined, (error) => {
      if (error) return disconnect()
      post('Profiler.setSamplingInterval', { interval: SAMPLING_US }, () => {
        profileStartedAt = now()
        post('Profiler.start', undefined, (startError) => {
          profiling = !startError
        })
      })
    })
  }

  let last = now()
  const tick = setInterval(() => {
    const t = now()
    const late = t - last - TICK_MS
    last = t
    if (late < MAIN_STALL_MS) return
    const stall = { from: t - late, to: t, at: Date.now() - late }
    if (profiling) pending.push(stall)
    else record(stall)
  }, TICK_MS)
  tick.unref?.()

  return {
    arm,
    stop(): void {
      stopped = true
      clearInterval(tick)
      finish()
    }
  }
}
