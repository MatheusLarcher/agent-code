/**
 * O cartão "Planejar antes de fazer?" (main/planSuggest.ts): o motivo que o agente deu e
 * os botões "Planejar" / "Fazer aqui". Quem responde é o App (planning/officePlanStart.ts →
 * answerPlanSuggestion), entregue por contexto para valer no chat e no monitor do
 * Escritório sem passar prop por todas as listas. Sem o contexto (prévia só leitura), sem botões.
 */
import { createContext, useContext, useState } from 'react'
import type { ChatEvent, PlanSuggestChoice } from '@shared/ipc'
import { IconTask } from './Icons'
import './planSuggest.css'

type PlanSuggest = Extract<ChatEvent, { kind: 'plan-suggest' }>
export type PlanSuggestAnswer = (suggestId: string, choice: PlanSuggestChoice) => void

export const PlanSuggestContext = createContext<PlanSuggestAnswer | null>(null)

const DONE: Record<PlanSuggestChoice, string> = {
  plan: 'Enviado ao Planejamento',
  here: 'Você escolheu fazer aqui'
}

export function PlanSuggestNote({ m }: { m: PlanSuggest }): JSX.Element {
  const answer = useContext(PlanSuggestContext)
  // O clique some com os botões na hora; a escolha gravada chega logo depois.
  const [picked, setPicked] = useState<PlanSuggestChoice | null>(null)
  const choice = m.choice ?? picked
  if (choice) {
    return (
      <div className="msg system-note chat-chips plan-suggest-done">
        <span className="chat-chip" role="status">
          <IconTask size={13} /> {DONE[choice]}
        </span>
      </div>
    )
  }
  const pick = (c: PlanSuggestChoice): void => {
    setPicked(c)
    answer?.(m.id, c)
  }
  return (
    <section className="plan-suggest" aria-label="Sugestão de planejamento">
      <div className="plan-suggest-head">
        <IconTask size={14} />
        <strong>Planejar antes de fazer?</strong>
      </div>
      <p className="plan-suggest-why">{m.motivo}</p>
      {answer && (
        <div className="plan-suggest-actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => pick('plan')}
            data-tip="Abre uma conversa de Planejamento com este mesmo pedido e para esta aqui"
          >
            Planejar
          </button>
          <button type="button" className="btn ghost" onClick={() => pick('here')} data-tip="O agente segue o pedido nesta conversa">
            Fazer aqui
          </button>
        </div>
      )}
    </section>
  )
}
