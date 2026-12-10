/**
 * O feed do chat no celular, espelhando o reduceMessages do renderer: o
 * histórico do `/api/history` mais os eventos ao vivo do SSE. Funções puras —
 * sempre devolvem uma lista nova (o React compara por referência).
 */
import type { QuestionCardEvent } from '@shared/ipc'
import { mergeQuestionCard } from '@shared/questionCard'
import type { ChatMsg, ConvSummary, UserMsg } from './types'

/** Eventos que são ESTADO, não conteúdo: uso da conta, "o turno emudeceu", plano,
 *  tarefas de fundo e o `heartbeat` (último sinal do CLI). No feed só engordariam a
 *  lista (a renderização é whitelist). */
export const STATE_ONLY = new Set(['rate-limit', 'stall-status', 'compacting', 'api-retry', 'prompt-suggestion', 'task-list', 'background-tasks', 'llm-call', 'tool-input-delta', 'turn-start', 'mirror-repair', 'agent-task', 'heartbeat'])

/** Chamadas que o PC desvia do feed: o plano de tarefas vira o card fixo. */
export const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate'])

type Loose = { kind?: string; name?: string; parentToolUseId?: string | null }

/** Trabalho de subagente nunca entra no feed (no PC vai para o painel de agentes). */
export function isSubagentEvent(e: Loose): boolean {
  return (e.kind === 'tool-use' || e.kind === 'tool-result') && e.parentToolUseId != null
}

export function isHiddenMessage(m: Loose | null | undefined): boolean {
  if (!m || !m.kind) return true
  if (STATE_ONLY.has(m.kind)) return true
  if (isSubagentEvent(m)) return true
  return m.kind === 'tool-use' && PLAN_TOOLS.has(m.name ?? '')
}

/** Junta um evento ao feed: texto e pensamento em streaming substituem pelo id (o ts
 *  da 1ª versão fica), resultado de ferramenta se acopla à chamada, `result` marca a
 *  última resposta como final. Tudo que entra ganha `ts` (a linha ao vivo conta por ele). */
export function reduce(list: ChatMsg[], e: ChatMsg): ChatMsg[] {
  if (STATE_ONLY.has(e.kind) || isSubagentEvent(e)) return list
  if (e.kind === 'tool-use' && PLAN_TOOLS.has(e.name)) return list
  if (e.kind === 'assistant-text' || e.kind === 'thinking') {
    const i = list.findIndex((m) => m.kind === e.kind && m.id === e.id)
    if (i >= 0) return replaceAt(list, i, { ...e, ts: list[i].ts ?? e.ts ?? Date.now() })
    return [...list, { ...e, ts: e.ts ?? Date.now() }]
  }
  if (e.kind === 'tool-result') {
    const j = list.findIndex((m) => m.kind === 'tool-use' && m.id === e.toolUseId)
    if (j < 0) return list
    return replaceAt(list, j, { ...list[j], result: { isError: e.isError, text: e.text } })
  }
  // Cartão de pergunta: o PC reemite o mesmo id a cada mudança (prazo, resposta) — funde no lugar.
  if (e.kind === 'question') return mergeQuestionCard(list, e as QuestionCardEvent)
  if (e.kind === 'result') {
    for (let k = list.length - 1; k >= 0; k--) {
      if (list[k].kind === 'assistant-text') return replaceAt(list, k, { ...list[k], answer: true })
    }
    return list
  }
  return [...list, e.ts ? e : { ...e, ts: Date.now() }]
}

function replaceAt(list: ChatMsg[], i: number, m: ChatMsg): ChatMsg[] {
  const next = list.slice()
  next[i] = m
  return next
}

/**
 * Uma lista recém-chegada (leve) herda o detalhe inteiro que o celular já tinha
 * carregado: a mesma mensagem (id) que em `prev` já não era `light` fica a de `prev`.
 * Ressincronização/paginação nunca faz o usuário baixar de novo o que já abriu.
 */
export function keepDetails(prev: readonly ChatMsg[], next: ChatMsg[]): ChatMsg[] {
  if (!next.some((m) => m.light)) return next
  const full = new Map<string, ChatMsg>()
  for (const m of prev) if (m.id && !m.light && (m.kind === 'tool-use' || m.kind === 'thinking')) full.set(m.id, m)
  if (!full.size) return next
  return next.map((m) => (m.light && m.id && full.has(m.id) ? (full.get(m.id) as ChatMsg) : m))
}

/** Os detalhes inteiros (`/api/history-details`) no lugar das versões leves de mesmo id; a mesma lista se nada mudou. */
export function mergeDetails(list: ChatMsg[], details: readonly ChatMsg[]): ChatMsg[] {
  const byId = new Map<string, ChatMsg>()
  for (const d of details) if (d.id) byId.set(d.id, d)
  if (!byId.size) return list
  let changed = false
  const out = list.map((m) => {
    const d = m.light && m.id ? byId.get(m.id) : undefined
    if (!d) return m
    changed = true
    return { ...d, light: false }
  })
  return changed ? out : list
}

/**
 * Reconcilia os ecos "Na fila" com a fila que o PC publica para a conversa: some
 * o que o PC já tirou da fila, entra o que está lá e o celular ainda não mostra
 * (ex.: enviado offline ou pelo próprio PC).
 */
export function syncQueued(messages: ChatMsg[], conv: Pick<ConvSummary, 'queued'> | null, now = Date.now()): ChatMsg[] {
  if (!conv) return messages
  const pending = (conv.queued ?? []).map((q) => q.text)
  let changed = false
  const kept = messages.filter((m) => {
    if (m.kind !== 'user' || !(m as UserMsg).queued) return true
    const i = pending.indexOf((m as UserMsg).text)
    if (i < 0) {
      changed = true
      return false
    }
    pending.splice(i, 1)
    return true
  })
  if (!pending.length) return changed ? kept : messages
  return [
    ...kept,
    ...pending.map((text, i): UserMsg => ({ kind: 'user', id: `queued-${now}-${i}`, text, queued: true }))
  ]
}
