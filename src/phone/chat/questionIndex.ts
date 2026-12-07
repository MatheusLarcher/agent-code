import type { ChatMsg, ConvSummary } from '../core/types'

export type Question = NonNullable<ConvSummary['questions']>[number]

/**
 * Sem índice do PC: as perguntas das mensagens à mão. Com índice (pedido sob demanda):
 * o índice vale para o que ele já conhecia; perguntas novas das mensagens recebidas depois
 * entram ao fim, e uma pergunta da fila que já saiu dela deixa de aparecer.
 */
export function reconcileQuestions(index: Question[] | undefined, messages: ChatMsg[], queuedIds: ReadonlySet<string>): Question[] {
  const local = messages.flatMap((m, position) => m.kind === 'user' && m.id
    ? [{ id: m.id, text: m.text, ts: m.ts, queued: m.queued, position }] : [])
  if (!index) return local
  const base = index.filter((q) => !q.queued || queuedIds.has(q.id))
  const known = new Set(base.map((q) => q.id))
  const queuedText = new Set(base.filter((q) => q.queued).map((q) => q.text))
  let position = Math.max(-1, ...base.map((q) => q.position || 0))
  const extra: Question[] = []
  for (const q of local) {
    if (known.has(q.id) || (q.queued && queuedText.has(q.text))) continue
    extra.push({ ...q, position: ++position })
  }
  return [...base, ...extra]
}
