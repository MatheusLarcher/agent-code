/**
 * Perguntas e permissões dos destinos, no fim do feed da Central (respondidas
 * com o `convId` DO DESTINO), e a linha apagada das já respondidas.
 *
 * Pergunta: o mesmo cartão do chat (QuestionCard), com quem pergunta no cabeçalho —
 * opções, várias perguntas, múltipla escolha, "Outro…" com ditado, "Ouvir" e prazo.
 * Permissão de ferramenta: Permitir / Sempre / Negar.
 */
import { useContext, type CSSProperties } from 'react'
import type { PermissionResponse } from '@shared/ipc'
import { questionCardOf } from '@shared/questionCard'
import type { CentralQuestionEntry } from '@shared/central'
import { describeTool } from '../components/toolDescribe'
import { QuestionCardsContext } from '../components/QuestionNote'
import { QuestionCard } from '../ui/QuestionCard'
import { useQuickDictation } from '../ui/useQuickDictation'
import type { CentralPendingQuestion } from './useCentral'
import { whoOf, type LabelOf } from './centralView'
import { CentralWho } from './CentralGlyph'

export interface CentralPendingProps {
  pending: readonly CentralPendingQuestion[]
  answer: (convId: string, res: PermissionResponse) => void | Promise<unknown>
}

export function CentralPending({ pending, answer }: CentralPendingProps): JSX.Element {
  return (
    <>
      {pending.map((q) => (
        <PendingCard key={`${q.convId}:${q.request.id}`} q={q} answer={answer} />
      ))}
    </>
  )
}

function PendingCard({ q, answer }: { q: CentralPendingQuestion } & Omit<CentralPendingProps, 'pending'>): JSX.Element {
  const api = useContext(QuestionCardsContext)
  const who = whoOf(q.label)
  const req = q.request
  const style = { '--c': q.label.color } as CSSProperties
  const questions = req.questions ?? []
  if (!questions.length) {
    const { verb, detail } = describeTool(req.toolName, req.input)
    const respond = (behavior: 'allow' | 'deny', always = false): void =>
      void answer(q.convId, { id: req.id, behavior, ...(always ? { always: true } : {}) })
    return (
      <div className="central-q" style={style} role="group" aria-label={`${who} pede permissão`}>
        <div className="central-who"><CentralWho label={q.label} suffix=" pede permissão:" /></div>
        <b>
          {verb}
          {detail ? ` ${detail}` : ''}
        </b>
        <div className="central-opts">
          <button type="button" className="central-opt" onClick={() => respond('allow')}>
            Permitir
          </button>
          <button type="button" className="central-opt" onClick={() => respond('allow', true)}>
            Sempre
          </button>
          <button type="button" className="central-opt" onClick={() => respond('deny')}>
            Negar
          </button>
        </div>
      </div>
    )
  }
  const card = questionCardOf(req)
  return (
    <div className="central-q central-q-card" style={style} role="group" aria-label={`${who} pergunta`}>
      <QuestionCard
        card={card}
        live
        title={<CentralWho label={q.label} suffix=" pergunta" />}
        onAnswer={(answers) => answer(q.convId, { id: req.id, behavior: 'allow', answers })}
        onCancel={() => answer(q.convId, { id: req.id, behavior: 'deny' })}
        onActivity={() => api?.activity(q.convId, card)}
        tts={api?.tts}
        useDictation={useQuickDictation}
        onError={api?.onError}
      />
    </div>
  )
}

/** Pergunta já respondida pela Central: uma linha apagada. */
export function CentralAnswered({ entry, labelFor }: { entry: CentralQuestionEntry; labelFor: LabelOf }): JSX.Element {
  const dest = labelFor(entry.convId)
  const text = `${entry.question} → ${entry.answer}`
  return (
    <div className="central-answered" style={{ '--c': dest.color } as CSSProperties} title={text}>
      <span className="central-answered-who"><CentralWho label={dest} /></span> · {text}
    </div>
  )
}
