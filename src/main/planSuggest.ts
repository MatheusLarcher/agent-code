/**
 * Sugestão de Planejamento (app_sugerir_planejamento): o agente, diante de um pedido
 * grande, mostra um cartão com o motivo e os botões "Planejar" / "Fazer aqui" (o
 * renderer decide o que cada um faz). Aqui fica só o portão da sessão: um cartão por
 * pedido, nenhuma ferramenta roda depois dele até o usuário responder, e o turno da
 * resposta não sugere de novo.
 */
import type { StartAgentOptions } from '../shared/ipc'

export const PLAN_SUGGEST_TOOL = 'app_sugerir_planejamento'
export const PLAN_SUGGEST_TOOL_FULL = `mcp__app__${PLAN_SUGGEST_TOOL}`
export const PLAN_SUGGEST_MOTIVO_MAX = 500

export const PLAN_SUGGEST_DESCRIPTION =
  'Suggest moving a BIG request to the Planning screen before doing it: the user sees your reason and two buttons, ' +
  '"Planejar" (the request goes to Planning) and "Fazer aqui" (you do it here). Call it BEFORE reading much or editing ' +
  'anything, only for a big request (a new feature or system, many files or steps, design decisions still open); never ' +
  'for a small, clear change, a question or a fix. After calling it, end your turn at once: no other tool, no edit. ' +
  'The answer comes as the next message; if the user chose to do it here, do not suggest again for that request.'

/** Quem nunca sugere: o Agent Manager, a conversa nascida de handoff, a tarefa do MCP de entrada, ou com a opção desligada. */
export function planSuggestAllowed(
  opts: Pick<StartAgentOptions, 'planning' | 'handoff' | 'inboundMcp'>,
  ligado: boolean | undefined
): boolean {
  return ligado !== false && !opts.planning && !opts.handoff && !opts.inboundMcp
}

export interface PlanSuggestReply {
  ok: boolean
  text: string
}

export class PlanSuggestGate {
  /** O cartão saiu neste turno: nada mais roda até a resposta. */
  private shown = false
  /** Este turno é o seguinte ao cartão (a resposta do usuário): não sugere de novo. */
  private answering = false

  /** Mensagem nova do usuário. */
  newTurn(): void {
    this.answering = this.shown
    this.shown = false
  }

  /** A chamada da ferramenta: `show` sai o cartão; recusada, nada aparece. */
  suggest(show: () => void): PlanSuggestReply {
    if (this.answering) {
      return { ok: false, text: 'The user already answered a Planning suggestion for this request. Do not suggest again: go on with the request here.' }
    }
    if (this.shown) return { ok: false, text: 'Already shown. End your turn now and wait for the user.' }
    this.shown = true
    show()
    return { ok: true, text: 'Shown to the user with the buttons "Planejar" and "Fazer aqui". End your turn NOW, in one short sentence, without calling any other tool or editing anything; the answer comes as the next message.' }
  }

  /** PreToolUse: o motivo da recusa, ou null para deixar rodar. */
  blocks(toolName: string): string | null {
    if (!this.shown || toolName === PLAN_SUGGEST_TOOL_FULL) return null
    return 'Aguardando a resposta do usuário à sugestão de Planejamento. Termine o turno agora, sem usar ferramentas.'
  }
}
