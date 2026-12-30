import { PROJECT_AUTO_START_MS } from '../../shared/handoffProject'
import { dirtyReason } from './projectQueueRules'

/**
 * A CONTAGEM da pasta suja: o plano que tem a vez e só não começa por haver
 * arquivos sem commit espera PROJECT_AUTO_START_MS; sem ação do usuário, começa
 * sozinho. Aqui só o relógio de cada plano, em memória — reabrir o app conta de
 * novo do zero. Quem confere a pasta e começa é o serviço (projectQueueService.ts).
 */
export class ProjectAutoStart {
  private readonly counting = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>()

  constructor(
    private readonly deps: { now(): number; due(loteId: string): Promise<void>; delayMs?: number }
  ) {}

  /** Começa a contar; `false` se o plano já estava contando (a hora de antes vale). */
  start(loteId: string): boolean {
    if (this.counting.has(loteId)) return false
    const delay = this.deps.delayMs ?? PROJECT_AUTO_START_MS
    // A contagem só sai do mapa depois do `due`: uma pergunta ao gate enquanto o git roda não começa outra.
    const timer = setTimeout(() => {
      void this.deps.due(loteId).finally(() => {
        if (this.counting.get(loteId) === item) this.counting.delete(loteId)
      })
    }, delay)
    timer.unref?.()
    const item = { at: this.deps.now() + delay, timer }
    this.counting.set(loteId, item)
    return true
  }

  /** A hora em que o plano começa sozinho (ms); `null` sem contagem. */
  at(loteId: string): number | null {
    return this.counting.get(loteId)?.at ?? null
  }

  /** Para a contagem; `true` se havia uma. */
  cancel(loteId: string): boolean {
    const item = this.counting.get(loteId)
    if (!item) return false
    clearTimeout(item.timer)
    return this.counting.delete(loteId)
  }

  cancelAll(): void {
    for (const loteId of [...this.counting.keys()]) this.cancel(loteId)
  }
}

/** O aviso (toast) de que o plano começa sozinho; o "Não iniciar" fica na conversa. */
export function autoStartText(planTitulo: string, files: number, delayMs = PROJECT_AUTO_START_MS): string {
  return `O plano "${planTitulo}" vai iniciar sozinho em ${Math.round(delayMs / 1000)} s: há ${dirtyReason(files)}. Para impedir, abra a conversa e clique em "Não iniciar".`
}
