/**
 * Cartão de pergunta no chat (main/questionCards.ts), lado das telas — PC e celular.
 */
import type { PermissionRequest, QuestionCardEvent } from './ipc'

/** O main reemite o MESMO id a cada mudança: funde no lugar (a ordem do chat é a da
 *  pergunta). A atualização pode vir sem as perguntas (resposta de pergunta livre):
 *  ficam as que já estavam; a hora é a da primeira. */
export function mergeQuestionCard<M extends { kind: string; id?: string; ts?: number }>(prev: M[], e: QuestionCardEvent): M[] {
  const i = prev.findIndex((m) => m.kind === 'question' && m.id === e.id)
  if (i < 0) return [...prev, { ...e, ts: Date.now() } as unknown as M]
  const old = prev[i] as unknown as QuestionCardEvent & { ts?: number }
  const copy = [...prev]
  copy[i] = { ...old, ...e, questions: e.questions.length ? e.questions : old.questions, ts: old.ts } as unknown as M
  return copy
}

/** O pedido pendente (fila de permissões, Central) como o cartão o desenha. */
export function questionCardOf(req: PermissionRequest): QuestionCardEvent {
  return {
    kind: 'question',
    id: req.id,
    questions: req.questions ?? [],
    estado: 'aberta',
    ...(req.deadline ? { deadline: req.deadline } : {}),
    ...(req.agentId ? { agentId: req.agentId } : {}),
    ...(req.agentLabel ? { agentLabel: req.agentLabel } : {})
  }
}
