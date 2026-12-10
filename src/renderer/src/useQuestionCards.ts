/**
 * O que o cartão de pergunta do chat do PC (QuestionNote) recebe do App: se ainda
 * espera resposta, responder, cancelar e renovar o prazo. A pergunta que trava vive
 * na fila de permissões; a livre (`app_perguntar`) só no cartão — responder a ela vai
 * pelo mesmo canal, e o main entrega ao agente.
 */
import { useMemo } from 'react'
import type { PermissionRequest, PermissionResponse, QuestionCardEvent } from '@shared/ipc'
import type { QuestionCardsApi } from './components/QuestionNote'
import type { TtsControls } from './components/ChatRows'
import type { PermissionQueues } from './permissionQueue'

export interface QuestionCardsDeps {
  permissionQueues: PermissionQueues
  respond: (convId: string, res: PermissionResponse) => Promise<void>
  hold: (convId: string, req: PermissionRequest | undefined, paused: boolean) => void
  tts: TtsControls | null
  notify: (tipo: 'erro', msg: string) => void
}

const pendingOf = (q: PermissionQueues, convId: string, id: string): PermissionRequest | undefined =>
  q[convId]?.find((r) => r.id === id)

/** O cartão aceita resposta: aberto e (livre ou com o pedido na fila). */
export function questionIsLive(q: PermissionQueues, convId: string, card: QuestionCardEvent): boolean {
  return card.estado === 'aberta' && (card.livre === true || !!pendingOf(q, convId, card.id))
}

export function useQuestionCards(d: QuestionCardsDeps): QuestionCardsApi {
  const { permissionQueues, respond, hold, tts, notify } = d
  return useMemo<QuestionCardsApi>(() => {
    const send = (convId: string, res: PermissionResponse): Promise<void> =>
      respond(convId, res).catch((err: unknown) => {
        notify('erro', `Não foi possível responder: ${err instanceof Error ? err.message : String(err)}`)
        throw err
      })
    return {
      isLive: (convId, card) => questionIsLive(permissionQueues, convId, card),
      answer: (convId, card, answers) => send(convId, { id: card.id, behavior: 'allow', answers }),
      cancel: (convId, card) => send(convId, { id: card.id, behavior: 'deny' }),
      activity: (convId, card) => {
        if (!card.livre) hold(convId, pendingOf(permissionQueues, convId, card.id), false)
      },
      tts,
      onError: (msg) => notify('erro', msg)
    }
  }, [permissionQueues, respond, hold, tts, notify])
}
