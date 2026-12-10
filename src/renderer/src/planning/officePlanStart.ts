/**
 * Planejar pelo Escritório ("📋 Planejar" / clique na TV vazia): o mesmo
 * caminho do "Novo planejamento" — o plano nasce no main ("Sem nome", pasta
 * plano-AAAAMMDD-HHMM) e a conversa de planejamento é criada pelo App —, mas
 * sem sair do Escritório, e o pedido inicial vai como a 1ª mensagem (é dela
 * que sai o nome do plano). Nada aqui lança: falha vira aviso e null.
 */
import type { PlanningFailure, PlanningRef, PlanningResult, PlanSuggestChoice } from '@shared/ipc'
import type { Conversation } from '../types'
import { isCentralConversation } from '@shared/central'
import { isSandboxCwd } from '../sandbox/sandboxFlow'
import { PLANNING_UNTITLED } from './planningConversation'
import { generatePlanningSlug } from './planningSlug'

export interface PlanStartApi {
  planningList(req: { projectCwd: string }): Promise<PlanningResult<{ slugs: string[] }>>
  planningCreate(req: PlanningRef & { titulo: string }): Promise<PlanningResult<object>>
}

export interface PlanStartDeps {
  api: PlanStartApi
  /** Cria a conversa de planejamento do slug (o App: createConversation com os campos do plano). */
  create: (slug: string, titulo: string) => Conversation
  /** Manda a 1ª mensagem (o envio normal do chat). */
  send: (conv: Conversation, text: string) => void
  notify: (kind: 'erro', text: string) => void
}

const why = (f: PlanningFailure): string => (f.code === 'rev_conflict' ? 'conflito de versão' : f.message)

/** Cria o plano e a conversa; devolve o id da conversa (null se falhou). */
export async function startOfficePlan(cwd: string, pedido: string, deps: PlanStartDeps): Promise<string | null> {
  try {
    const list = await deps.api.planningList({ projectCwd: cwd })
    const slug = generatePlanningSlug(new Date(), list.ok ? list.slugs : [])
    const res = await deps.api.planningCreate({ projectCwd: cwd, slug, titulo: PLANNING_UNTITLED })
    if (!res.ok) {
      deps.notify('erro', `Não consegui criar o planejamento: ${why(res)}`)
      return null
    }
    const conv = deps.create(slug, PLANNING_UNTITLED)
    if (pedido.trim()) deps.send(conv, pedido.trim())
    return conv.id
  } catch (err) {
    deps.notify('erro', `Não consegui criar o planejamento: ${err instanceof Error ? err.message : String(err)}`)
    return null
  }
}

/** A mensagem do "Fazer aqui": o agente segue na conversa (e o main não deixa sugerir de novo neste turno). */
export const PLAN_SUGGEST_HERE_TEXT = 'Pode fazer aqui mesmo, sem o Planejamento.'

export interface PlanSuggestDeps extends PlanStartDeps {
  /** Grava a escolha no cartão (os botões somem, no PC e no celular). */
  mark: (choice: PlanSuggestChoice) => void
  /** O Parar da conversa (só chamado com ela ocupada). */
  stop: () => void
  busy: boolean
  /** "Fazer aqui": a mensagem normal na conversa. */
  reply: (text: string) => void
}

/**
 * A resposta ao cartão "Planejar antes de fazer?" (main/planSuggest.ts). "Planejar" para o
 * turno e manda o MESMO pedido (a última mensagem antes do cartão) ao Planejamento — `send`
 * é quem leva os anexos; "Fazer aqui" responde na conversa. Cartão já respondido ou que
 * não existe: nada. Devolve o id da conversa de planejamento (ou null).
 */
export async function answerPlanSuggestion(
  conv: Conversation,
  suggestId: string,
  choice: PlanSuggestChoice,
  deps: PlanSuggestDeps
): Promise<string | null> {
  const at = conv.messages.findIndex((m) => m.kind === 'plan-suggest' && m.id === suggestId)
  const card = conv.messages[at]
  if (!card || card.kind !== 'plan-suggest' || card.choice) return null
  deps.mark(choice)
  if (choice === 'here') {
    deps.reply(PLAN_SUGGEST_HERE_TEXT)
    return null
  }
  if (deps.busy) deps.stop()
  const pedido = conv.messages.slice(0, at).reverse().find((m) => m.kind === 'user' && !m.injected)
  return startOfficePlan(conv.cwd, pedido?.kind === 'user' ? pedido.text : '', deps)
}

/**
 * Os projetos para o formulário: as pastas das conversas, pelo nome — sem a
 * Central e sem as pastas do sandbox (a barra lateral também não oferece
 * "Novo planejamento" no Sandbox).
 */
export function planProjectsOf(conversations: readonly Conversation[], sandboxRoot = ''): Array<{ cwd: string; name: string }> {
  const seen = new Map<string, string>()
  for (const c of conversations) {
    if (!c.cwd || isCentralConversation(c) || isSandboxCwd(sandboxRoot, c.cwd) || seen.has(c.cwd)) continue
    seen.set(c.cwd, c.cwd.split(/[\\/]+/).filter(Boolean).pop() ?? c.cwd)
  }
  return [...seen].map(([cwd, name]) => ({ cwd, name })).sort((a, b) => a.name.localeCompare(b.name))
}
