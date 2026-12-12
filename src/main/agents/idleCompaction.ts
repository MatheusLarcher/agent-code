import type { ChatEvent } from '../../shared/ipc'

/**
 * Compactação com a conversa parada. O CLI só compacta quando o usuário manda a
 * próxima mensagem — e ele espera o resumo antes da resposta. Aqui o turno que
 * terminou acima do limiar arma um relógio: ninguém mexeu na conversa nesse
 * tempo, o app manda o `/compact` sozinho. Mensagem nova antes disso é respondida
 * primeiro (o CLI tem folga, `COMPACT_HEADROOM`) e o fim dela arma de novo.
 */

/** Abaixo dos 5 min do cache de prompt mais curto: o resumo ainda lê o histórico do cache. */
export const IDLE_COMPACT_DELAY_MS = 4 * 60_000

export interface IdleCompactorDeps {
  delayMs?: number
  /** Limiar da conversa em tokens; `null` = esta conversa não compacta parada. */
  threshold: (convId: string) => number | null
  /** Só quando nada está em andamento na conversa. Falso: fica para o próximo fim de turno. */
  compact: (convId: string) => void
}

export function createIdleCompactor(deps: IdleCompactorDeps): {
  observe: (convId: string, event: ChatEvent) => void
  dispose: (convId: string) => void
} {
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  // Conversas cujo próximo `result` é o da própria compactação: não rearma (a que falhou não entra em laço).
  const fired = new Set<string>()
  const cancel = (convId: string): void => {
    clearTimeout(timers.get(convId))
    timers.delete(convId)
  }
  return {
    observe(convId, event) {
      if (event.kind !== 'result' && event.kind !== 'error') return
      cancel(convId)
      if (fired.delete(convId) || event.kind !== 'result' || event.isError) return
      const limit = deps.threshold(convId)
      if (limit === null || (event.contextTokens ?? 0) < limit) return
      const timer = setTimeout(() => {
        timers.delete(convId)
        fired.add(convId)
        deps.compact(convId)
      }, deps.delayMs ?? IDLE_COMPACT_DELAY_MS)
      timer.unref?.()
      timers.set(convId, timer)
    },
    dispose(convId) {
      cancel(convId)
      fired.delete(convId)
    }
  }
}
