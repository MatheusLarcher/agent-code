/**
 * O lado do App do cartão "Planejar antes de fazer?" (main/planSuggest.ts):
 * - `capture`: quando o cartão chega, guarda o pedido em voo (texto inteiro e anexos) —
 *   depois do fim do turno o `inflightRef` some, e a bolha só tem miniaturas e nomes;
 * - `answer`: "Planejar" / "Fazer aqui", do PC ou do celular (answerPlanSuggestion).
 * O pedido guardado vive só na memória: depois de reiniciar o app, "Planejar" leva só o texto.
 */
import { useCallback, useRef } from 'react'
import type { FileAttachment, FileRefAttachment, ImageAttachment, PlanSuggestChoice } from '@shared/ipc'
import type { Conversation } from '../types'
import { answerPlanSuggestion, type PlanStartApi } from './officePlanStart'
import { planningConversationFields } from './planningConversation'

/** O pedido como saiu: o que o `dispatch` do App recebe. */
export interface SuggestedRequest {
  full: string
  text: string
  images: ImageAttachment[]
  thumbs: string[]
  files: FileAttachment[]
  fileRefs: FileRefAttachment[]
}

type Dispatch = (conv: Conversation, full: string, text: string, images: ImageAttachment[], thumbs: string[], files: FileAttachment[], fileRefs?: FileRefAttachment[]) => unknown

export interface PlanSuggestAppDeps {
  api: PlanStartApi
  conversations: () => readonly Conversation[]
  inflight: (cid: string) => { msgId: string; full: string; images: ImageAttachment[]; files: FileAttachment[]; fileRefs: FileRefAttachment[] } | undefined
  busy: (cid: string) => boolean
  patchConv: (cid: string, fn: (c: Conversation) => Conversation) => void
  interrupt: (cid: string) => void
  dispatch: Dispatch
  createConversation: (cwd: string, id: string | undefined, extra: Partial<Conversation>, select: boolean) => Conversation
  notify: (kind: 'erro', text: string) => void
}

const MAX_KEPT = 20

export function usePlanSuggest(deps: PlanSuggestAppDeps): {
  capture: (cid: string, suggestId: string) => void
  answer: (cid: string, suggestId: string, choice: PlanSuggestChoice, fromPhone?: boolean) => void
} {
  const depsRef = useRef(deps)
  depsRef.current = deps
  const kept = useRef(new Map<string, SuggestedRequest>())

  const capture = useCallback((cid: string, suggestId: string): void => {
    const d = depsRef.current
    const fly = d.inflight(cid)
    if (!fly) return
    const bubble = d.conversations().find((c) => c.id === cid)?.messages.find((m) => m.kind === 'user' && m.id === fly.msgId)
    const text = bubble?.kind === 'user' ? bubble.text : fly.full
    const thumbs = bubble?.kind === 'user' ? (bubble.images ?? []) : []
    kept.current.set(suggestId, { full: fly.full, text, images: fly.images, thumbs, files: fly.files, fileRefs: fly.fileRefs })
    if (kept.current.size > MAX_KEPT) kept.current.delete(kept.current.keys().next().value as string)
  }, [])

  const answer = useCallback((cid: string, suggestId: string, choice: PlanSuggestChoice, fromPhone = false): void => {
    const d = depsRef.current
    const conv = d.conversations().find((c) => c.id === cid)
    if (!conv) return
    const request = kept.current.get(suggestId)
    kept.current.delete(suggestId)
    void answerPlanSuggestion(conv, suggestId, choice, {
      api: d.api,
      notify: d.notify,
      busy: d.busy(cid),
      stop: () => d.interrupt(cid),
      mark: (c) =>
        d.patchConv(cid, (x) => ({
          ...x,
          messages: x.messages.map((m) => (m.kind === 'plan-suggest' && m.id === suggestId ? { ...m, choice: c } : m))
        })),
      reply: (text) => void d.dispatch(conv, text, text, [], [], []),
      // Do celular, a conversa nasce ao fundo (como o "+ Novo planejamento" de lá); no PC, abre.
      create: (slug, titulo) => d.createConversation(conv.cwd, undefined, planningConversationFields(slug, titulo), !fromPhone),
      send: (planConv, text) =>
        void (request
          ? d.dispatch(planConv, request.full, request.text, request.images, request.thumbs, request.files, request.fileRefs)
          : d.dispatch(planConv, text, text, [], [], []))
    })
  }, [])

  return { capture, answer }
}
