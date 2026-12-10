/**
 * O cartão "Planejar antes de fazer?" no celular: o mesmo do PC (PlanSuggestNote), com os
 * botões indo ao PC pela ponte (/api/conversation, tipo plan-suggest) — quem cria o
 * planejamento ou responde "Fazer aqui" é o renderer do PC, pelo mesmo caminho do clique lá.
 */
import { useState } from 'react'
import type { ChatEvent, PlanSuggestChoice } from '@shared/ipc'
import '@renderer/components/planSuggest.css'
import { client, toast } from '../app/runtime'
import { errorText } from '../core/net'
import { useStore } from '../core/store'
import { Icon } from '../ui/icons'

type PlanSuggest = Extract<ChatEvent, { kind: 'plan-suggest' }>

const DONE: Record<PlanSuggestChoice, string> = {
  plan: 'Enviado ao Planejamento: a conversa nova aparece na lista',
  here: 'Você escolheu fazer aqui'
}

export function PlanSuggestCard({ m }: { m: PlanSuggest }): JSX.Element {
  const convId = useStore(client.store, (s) => s.convId)
  const [picked, setPicked] = useState<PlanSuggestChoice | null>(null)
  const choice = m.choice ?? picked
  if (choice) return <div className="msg system">{DONE[choice]}</div>
  const pick = (c: PlanSuggestChoice): void => {
    if (!convId) return
    setPicked(c)
    client.conversationAction({ type: 'plan-suggest', convId, suggestId: m.id, choice: c }).catch((err) => {
      setPicked(null)
      toast(errorText(err), 'erro')
    })
  }
  return (
    <section className="plan-suggest" aria-label="Sugestão de planejamento">
      <div className="plan-suggest-head">
        <Icon name="plans" size={15} />
        <strong>Planejar antes de fazer?</strong>
      </div>
      <p className="plan-suggest-why">{m.motivo}</p>
      <div className="plan-suggest-actions">
        <button type="button" className="btn primary" onClick={() => pick('plan')}>
          Planejar
        </button>
        <button type="button" className="btn ghost" onClick={() => pick('here')}>
          Fazer aqui
        </button>
      </div>
    </section>
  )
}
