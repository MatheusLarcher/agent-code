/**
 * O cartão de pergunta no chat do PC (conversa, Planejamento, tela do Escritório).
 * Se o pedido ainda espera resposta, e as ações, vêm do App pelo contexto; sem o
 * contexto (prévia só leitura) o cartão mostra só o resumo.
 */
import { createContext, useContext } from 'react'
import type { QuestionAnswer, QuestionCardEvent } from '@shared/ipc'
import { QuestionCard } from '../ui/QuestionCard'
import { useQuickDictation } from '../ui/useQuickDictation'
import type { TtsControls } from './ChatRows'

export interface QuestionCardsApi {
  /** O cartão ainda aceita resposta (pergunta que trava: o pedido está na fila). */
  isLive: (convId: string, card: QuestionCardEvent) => boolean
  answer: (convId: string, card: QuestionCardEvent, answers: QuestionAnswer[]) => Promise<unknown>
  cancel: (convId: string, card: QuestionCardEvent) => Promise<unknown>
  /** Toque no cartão: o prazo recomeça. */
  activity: (convId: string, card: QuestionCardEvent) => void
  tts?: TtsControls | null
  onError: (msg: string) => void
}

export const QuestionCardsContext = createContext<QuestionCardsApi | null>(null)

export function QuestionNote({ m, convId }: { m: QuestionCardEvent; convId?: string | null }): JSX.Element {
  const api = useContext(QuestionCardsContext)
  const cid = convId ?? ''
  const live = !!api && !!cid && api.isLive(cid, m)
  return (
    <QuestionCard
      card={m}
      live={live}
      onAnswer={(answers) => api?.answer(cid, m, answers)}
      onCancel={() => api?.cancel(cid, m)}
      onActivity={() => api?.activity(cid, m)}
      tts={api?.tts}
      useDictation={useQuickDictation}
      onError={api?.onError}
    />
  )
}
