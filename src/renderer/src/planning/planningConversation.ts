/**
 * Regras da conversa de planejamento (Conversation.mode === 'planning'), fora
 * do App.tsx para serem testáveis sem montar a janela inteira.
 *
 * - A sessão dela sobe como o Agent Manager (StartAgentOptions.planning).
 * - O MODELO dela é decidido no main (planningStartOptions), uma vez, na subida:
 *   a primeira mensagem viaja como autoPrompt para o Automático do Manager, e
 *   o Automático da CONVERSA (revalidar a cada mensagem) nunca roda para ela.
 * - Ela nasce com um modelo concreto de placeholder — nunca o sentinel do
 *   Automático — para nenhum caminho `isAutoModel(conv.model)` do App pegá-la.
 */
import type { AgentCodeApi } from '@shared/api'
import { isCentralConversation } from '@shared/central'
import {
  clampEffortToModel,
  isAutoEffort,
  isAutoModel,
  modelSupportsFastMode,
  PLANNING_AUTO_FALLBACK,
  type PlanningConfig,
  PLANNING_MODELS,
  type AutoPrompt,
  type PlanningRef,
  type StartAgentOptions
} from '@shared/ipc'
import type { Conversation } from '../types'

type PlanningShape = Pick<Conversation, 'mode' | 'planningSlug' | 'handoffSlug'>

/** A conversa é uma Tela de Planejamento (e sabe qual plano abrir)? */
export function isPlanningConversation<T extends Pick<Conversation, 'mode' | 'planningSlug'>>(
  conv: T | null | undefined
): conv is T & { mode: 'planning'; planningSlug: string } {
  return !!conv && conv.mode === 'planning' && typeof conv.planningSlug === 'string' && conv.planningSlug !== ''
}

/** O Automático da conversa (modelo, esforço ou os dois) revalida o par a cada
 *  mensagem? Nunca na de planejamento: lá quem decide é o main, na subida da
 *  sessão do Manager. */
export function revalidatesAuto(conv: PlanningShape & Pick<Conversation, 'model' | 'effort'>): boolean {
  return (isAutoModel(conv.model) || isAutoEffort(conv.effort)) && !isPlanningConversation(conv)
}

/** Os campos do startAgent que dependem do tipo da conversa: o plano que o
 *  Manager conduz (planejamento), o plano de onde a conversa nasceu (handoff)
 *  e o autoPrompt, quando houver. Conversa normal: só o autoPrompt. */
export function sessionStartFields(
  conv: PlanningShape,
  auto?: AutoPrompt
): Pick<StartAgentOptions, 'planning' | 'handoff' | 'autoPrompt'> {
  const out: Pick<StartAgentOptions, 'planning' | 'handoff' | 'autoPrompt'> = {}
  if (isPlanningConversation(conv)) out.planning = { slug: conv.planningSlug }
  // O main recusa Manager + handoff na mesma sessão: o planejamento prevalece.
  else if (typeof conv.handoffSlug === 'string' && conv.handoffSlug) out.handoff = { slug: conv.handoffSlug }
  if (auto) out.autoPrompt = auto
  return out
}

/** O que uma conversa nova precisa para ser a implementação do handoff de `slug`.
 *  Modelo e esforço são os do Agent Manager NA HORA do envio (o último que o
 *  usuário escolheu na Tela de Planejamento). Automático segue Automático: a
 *  conversa leva o sentinel e o Automático dela revalida a cada mensagem, como
 *  em qualquer conversa. `fastMode`: a escolha do botão do envio ("Leitura
 *  guiada" ligada); só vale se o modelo do Manager tiver fast mode. Sem ela, como
 *  sempre foi: sem fast mode. */
export function handoffConversationFields(
  slug: string,
  titulo: string | undefined,
  manager: PlanningConfig,
  origin?: { projectCwd: string; prompts: readonly string[] },
  fastMode = false
): Pick<Conversation, 'handoffSlug' | 'handoffPlan' | 'title' | 'model' | 'effort' | 'fastMode'> {
  const nome = titulo?.trim() || slug
  return {
    handoffSlug: slug,
    ...(origin ? { handoffPlan: { projectCwd: origin.projectCwd, slug, titulo: nome, prompts: [...origin.prompts] } } : {}),
    title: `Implementação: ${nome}`,
    ...handoffModelFields(manager, fastMode)
  }
}

/** Modelo, esforço e fast mode da implementação a partir do par escolhido (o do
 *  Manager ou o do seletor do envio). Cada dimensão segue a escolha: Automático
 *  segue Automático, e o esforço fixo é recortado ao teto do modelo fixo. */
export function handoffModelFields(
  choice: PlanningConfig,
  fastMode = false
): Pick<Conversation, 'model' | 'effort' | 'fastMode'> {
  return {
    model: choice.model,
    effort:
      isAutoEffort(choice.effort) || isAutoModel(choice.model) ? choice.effort : clampEffortToModel(choice.model, choice.effort),
    fastMode: modelSupportsFastMode(choice.model) && fastMode
  }
}

/** Reenvio na MESMA conversa com o par escolhido no seletor do envio: os campos
 *  que ela passa a ter, ou null quando nada muda (a sessão não reinicia à toa).
 *  O fast mode dela continua, se o modelo novo tiver. */
export function handoffTargetSwitch(
  target: Pick<Conversation, 'model' | 'effort' | 'fastMode'>,
  picked: PlanningConfig,
  fastMode = false
): Pick<Conversation, 'model' | 'effort' | 'fastMode'> | null {
  const next = handoffModelFields(picked, fastMode || target.fastMode === true)
  const same = next.model === target.model && next.effort === target.effort && next.fastMode === (target.fastMode === true)
  return same ? null : next
}

/** Reenvio na MESMA conversa de implementação: os arquivos novos entram na
 *  lista de prompts do plano dela (sem repetir). Sem `handoffPlan`, fica igual. */
export function withHandoffPrompts<C extends Pick<Conversation, 'handoffPlan'>>(conv: C, names: readonly string[]): C {
  const plan = conv.handoffPlan
  if (!plan) return conv
  const prompts = [...new Set([...plan.prompts, ...names])]
  return prompts.length === plan.prompts.length ? conv : { ...conv, handoffPlan: { ...plan, prompts } }
}

type FastModeShape = Pick<Conversation, 'cwd' | 'fastMode' | 'mode' | 'planningSlug'> & { id?: string }

/** O fast mode com que uma conversa nova do projeto `folder` nasceria — a regra do
 *  createConversation do App: a última conversa do projeto (fora planejamento e
 *  Central; a lista vem da mais nova) ou, sem ela, a ativa. É o valor inicial do
 *  botão de Fast mode do envio para implementação. */
export function inheritedFastMode(
  conversations: readonly FastModeShape[],
  folder: string,
  active: FastModeShape | null | undefined
): boolean {
  const usable = (c: FastModeShape | null | undefined): c is FastModeShape =>
    !!c && !isPlanningConversation(c) && !isCentralConversation(c)
  const sameFolder = conversations.find((c) => c.cwd === folder && usable(c))
  return sameFolder?.fastMode ?? (usable(active) ? active.fastMode : undefined) ?? false
}

/**
 * O plano de onde veio uma conversa de implementação, para o "Plano: <título>"
 * do cabeçalho. O título preferido é o da conversa de planejamento desse plano
 * (acompanha o roteiro); sem ela, o gravado no envio. Conversa de handoff
 * antiga (só `handoffSlug`) usa a pasta dela e o slug. Outra conversa: null.
 */
export function handoffPlanOf(
  conv: Pick<Conversation, 'cwd' | 'mode' | 'planningSlug' | 'handoffSlug' | 'handoffPlan'>,
  all: readonly Pick<Conversation, 'cwd' | 'mode' | 'planningSlug' | 'title'>[]
): { projectCwd: string; slug: string; titulo: string } | null {
  if (isPlanningConversation(conv)) return null
  const projectCwd = conv.handoffPlan?.projectCwd ?? conv.cwd
  const slug = conv.handoffPlan?.slug ?? conv.handoffSlug
  if (!slug || !projectCwd) return null
  const planning = all.find((c) => c.cwd === projectCwd && isPlanningConversation(c) && c.planningSlug === slug)
  const titulo = planning?.title.trim() || conv.handoffPlan?.titulo || slug
  return { projectCwd, slug, titulo }
}

/** Título com que nasce um planejamento criado sem pedir nome (roteiro e
 *  conversa). A 1ª mensagem troca pelo nome automático (conversationTitle.ts). */
export const PLANNING_UNTITLED = 'Sem nome'

/**
 * O título do roteiro de um plano que JÁ existe (o que o cabeçalho da tela
 * mostra), para a conversa que o reabre nascer com o mesmo nome. "Sem nome"
 * volta como está: a conversa nasce "Sem nome" e a 1ª mensagem dá o nome
 * (conversationTitle.ts), como num plano recém-criado. Nunca lança: plano
 * ilegível, IPC fora ou título vazio → undefined (fica "Planejamento: <slug>").
 *
 * Não fecha o que abriu: o planningOpen registra a vigia do plano nesta
 * janela e a tela que abre logo em seguida só a reaproveita. Fechar aqui
 * desligaria a vigia de uma tela desse plano que já estivesse aberta.
 */
export async function existingPlanTitle(
  api: Pick<AgentCodeApi, 'planningOpen'>,
  ref: PlanningRef
): Promise<string | undefined> {
  try {
    const res = await api.planningOpen(ref)
    const titulo = res?.ok ? res.plan.roteiro.titulo?.trim() : ''
    return titulo || undefined
  } catch {
    return undefined
  }
}

/** O que uma conversa nova precisa para ser a Tela de Planejamento de `slug`.
 *  Modelo/esforço são só placeholder: o main os troca pelo par do Manager.
 *  Com `titulo` (o plano acabou de nascer, ou o do roteiro ao reabrir — ver
 *  existingPlanTitle) a conversa leva o MESMO nome do roteiro — é o que mantém
 *  a barra lateral e o cabeçalho da tela iguais; sem ele, usa o slug. */
export function planningConversationFields(
  slug: string,
  titulo?: string
): Pick<
  Conversation,
  'mode' | 'planningSlug' | 'title' | 'model' | 'effort' | 'fastMode'
> {
  return {
    mode: 'planning',
    planningSlug: slug,
    title: titulo?.trim() || `Planejamento: ${slug}`,
    model: PLANNING_AUTO_FALLBACK.model,
    effort: PLANNING_AUTO_FALLBACK.effort,
    fastMode: false
  }
}

/** Rótulo legível de um model id (o próprio id se não estiver na lista). */
export function managerModelLabel(model: string): string {
  return PLANNING_MODELS.find((m) => m.id === model)?.label ?? model
}
