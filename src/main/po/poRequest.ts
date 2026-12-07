import type { BoardConfig, BoardItem, BoardItemStatus } from '../../shared/ipc'
import { isResumedCard } from './poCloseDefault'
import type { PoGitEvidence } from './poGit'
import { formatPoNextPrompt, type PoNextPrompt } from './poHold'
import type { PoAuthorization } from '../../shared/poAuthorization'
import { formatPoAuthorizationClose, formatPoAuthorizationOpen } from './poAuthorization'
import { buildPoPrompt, formatPoEnvioEtapas, type PoCall, type PoEnvioEtapa, type PoLedgerTask, type PoOrphanEtapa, type PoPhase, type PoTurnLog } from './poPrompt'
import type { PoObserverRequest } from './poProviders'
import { buildPoPedidoDigest, poPedidoRules } from './poPedidoPrompt'

/**
 * A montagem do pedido de UMA rodada do PO ao modelo: o digest e a requisição
 * congelada que as rotas (Claude, Luna) recebem. Saiu de po.ts pelo teto de
 * tamanho — lá fica a fila, o cooldown e a ordem das coisas; aqui, só o que vai
 * no pedido.
 */

/** O cartão como o digest e o gate o veem: id, título efetivo e status efetivo. */
export interface PoDigestCard {
  id: string
  title: string
  status: BoardItemStatus
  /** Cartão "a fazer" de OUTRA conversa do projeto (poForeign.ts). */
  foreign?: boolean
}

export function poDigestCards(cards: readonly BoardItem[], foreign?: ReadonlySet<string>): PoDigestCard[] {
  return cards.map((card) => ({
    id: card.id,
    title: card.poTitle ?? card.sourceTitle,
    status: card.poStatus ?? card.sourceStatus,
    ...(foreign?.has(card.id) ? { foreign: true } : {})
  }))
}

export interface PoRequestInput {
  config: BoardConfig
  convId: string
  cwd: string
  projectId: string
  phase: PoPhase
  cards: readonly BoardItem[]
  userText: string
  calls: readonly PoCall[]
  reply?: string | null
  /** Só no fechamento: as mensagens do agente antes da resposta final e os turnos adiados. */
  messages?: readonly string[]
  earlier?: readonly PoTurnLog[]
  ledgerTasks: PoLedgerTask[]
  background: readonly string[]
  /** Os cartões que este fechamento julga (`poReturnedCards`). */
  returned: readonly BoardItem[]
  /** O git da pasta (poGit.ts); `null`/ausente: a seção some. */
  git?: PoGitEvidence | null
  /** Só no fechamento: o próximo prompt da fila (poHold.ts); ausente, sem SEGURAR. */
  next?: PoNextPrompt | null
  /** A autorização de commit/push da conversa e se ela tem fila (poAuthorization.ts). */
  authorization?: { current: PoAuthorization | null; hasQueue: boolean } | null
  /** Só no fechamento: as etapas do prompt sem cartão (`PoDeps.orphanEtapas`); vazia, sem seção. */
  orphans?: readonly PoOrphanEtapa[]
  /** Só no fechamento: o placar do envio corrente (`PoDeps.envioEtapas`); vazio, sem seção. */
  envioEtapas?: readonly PoEnvioEtapa[]
  /** Os cartões "a fazer" de outra conversa (poForeign.ts): saem marcados no digest. */
  foreign?: ReadonlySet<string>
  /** O cartão de pedido aberto da conversa (BoardService.pedidoAberto); `null`: PEDIDO NOVO. */
  pedido?: BoardItem | null
  correlationId: string
}

/** O fechamento por pedido: instrução curta + digest enxuto, mais a fila quando houver. */
function pedidoPrompt(input: PoRequestInput): string {
  const fila = !!input.next || (input.envioEtapas?.length ?? 0) > 0
  const pedido = input.pedido ?? null
  const partes = [
    poPedidoRules({ fila, autorizacao: !!input.authorization }),
    '---',
    buildPoPedidoDigest({
      userText: input.userText,
      cartao: pedido ? { id: pedido.id, titulo: pedido.poTitle ?? pedido.sourceTitle, checklist: pedido.checklist ?? [] } : null,
      arquivos: input.git?.status ?? [],
      reply: input.reply ?? null
    })
  ]
  if (input.envioEtapas?.length) partes.push(formatPoEnvioEtapas(input.envioEtapas))
  if (input.next) partes.push(formatPoNextPrompt(input.next))
  return partes.join('\n\n')
}

/** As seções que só existem conforme a conversa: a autorização e o próximo prompt. */
function extraSections(input: PoRequestInput): string[] {
  const out: string[] = []
  const auth = input.authorization
  if (input.phase === 'open' && auth) out.push(formatPoAuthorizationOpen(auth.current, auth.hasQueue))
  if (input.phase === 'close' && auth?.current) out.push(formatPoAuthorizationClose(auth.current))
  if (input.phase === 'close' && input.next) out.push(formatPoNextPrompt(input.next))
  return out
}

export function buildPoRequest(input: PoRequestInput): PoObserverRequest {
  const prompt = input.phase === 'close' ? pedidoPrompt(input) : legacyPrompt(input)
  return freeze(input, prompt)
}

function legacyPrompt(input: PoRequestInput): string {
  const base = buildPoPrompt({
    userText: input.userText,
    cards: poDigestCards(input.cards, input.foreign),
    calls: [...input.calls],
    phase: input.phase,
    ledgerTasks: input.ledgerTasks,
    agentReply: input.reply,
    agentMessages: input.messages,
    earlierTurns: input.earlier,
    background: input.background,
    returned: input.returned.map((card) => card.id),
    resumed: input.returned.filter(isResumedCard).map((card) => card.id),
    git: input.git,
    orphans: input.orphans,
    envioEtapas: input.envioEtapas
  })
  return [base, ...extraSections(input)].join('\n\n')
}

function freeze(input: PoRequestInput, prompt: string): PoObserverRequest {
  return Object.freeze({
    prompt,
    model: input.config.po.model,
    conversationId: input.convId,
    cwd: input.cwd,
    projectId: input.projectId,
    phase: input.phase,
    cards: Object.freeze(input.cards.map((card) => Object.freeze({
      id: card.id,
      projectId: card.projectId,
      projectCwd: card.projectCwd,
      conversationId: card.conversationId,
      sourceTitle: card.sourceTitle,
      sourceStatus: card.sourceStatus,
      poTitle: card.poTitle,
      poStatus: card.poStatus
    }))),
    correlationId: input.correlationId
  })
}
