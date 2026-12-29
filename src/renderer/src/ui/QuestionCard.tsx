/**
 * A pergunta do agente como cartão NO CHAT (nenhum modal): opções com descrição,
 * escolha única ou múltipla, "Outro…" com texto livre (e ditado, onde houver), "Ouvir",
 * várias perguntas com "Responder" só quando todas têm resposta, "Cancelar" e a barra
 * do prazo (tocar no cartão renova). Respondido, fica no histórico com o que foi
 * escolhido. O mesmo componente no PC e no celular — só os ganchos mudam.
 *
 * Trilho cheio: o agente está parado esperando (AskUserQuestion). Trilho tracejado:
 * pergunta livre (`app_perguntar`), o agente segue trabalhando e não há prazo.
 */
import { useRef, useState, type ReactNode } from 'react'
import type { QuestionAnswer, QuestionCardEvent } from '@shared/ipc'
import { questionSpeechText } from '@shared/speechText'
import { quemPede } from '@shared/permissionOrigin'
import { CountdownBar } from './CountdownBar'
import type { TtsControls } from '../components/ChatRows'
import { IconCheck, IconHelp, IconMic, IconSpeaker, IconStopSmall } from '../components/Icons'
import './questionCard.css'

export interface Dictation {
  recording: boolean
  busy: boolean
  toggle: () => void
}
/** Ditado do "Outro…" (no PC, `useQuickDictation`). Precisa ser o MESMO hook durante a vida do cartão. */
export type UseDictation = (onText: (text: string) => void, onError: (msg: string) => void) => Dictation | null
const noDictation: UseDictation = () => null

export interface QuestionCardProps {
  card: QuestionCardEvent
  /** O pedido ainda espera resposta: os botões valem. Falso = só o resumo. */
  live: boolean
  /** Pode devolver uma promessa: se falhar, o cartão volta a aceitar clique. */
  onAnswer: (answers: QuestionAnswer[]) => void | Promise<unknown>
  onCancel: () => void | Promise<unknown>
  /** Toque no cartão: o usuário está respondendo, o prazo recomeça. */
  onActivity?: () => void
  tts?: TtsControls | null
  useDictation?: UseDictation
  onError?: (msg: string) => void
  /** Troca o "O agente pergunta" do cabeçalho (a Central põe quem é o destino). */
  title?: ReactNode
}

const OTHER = '__other__'

export function QuestionCard(props: QuestionCardProps): JSX.Element {
  if (!props.live || props.card.estado !== 'aberta') return <QuestionDone card={props.card} />
  return <QuestionOpen {...props} />
}

const STATUS: Record<QuestionCardEvent['estado'], string> = {
  aberta: 'Ficou sem resposta',
  respondida: 'Respondida',
  dispensada: 'Dispensada',
  'sem-resposta': 'Ficou sem resposta'
}

/** O resumo no histórico: cada pergunta com o que foi escolhido. */
function QuestionDone({ card }: { card: QuestionCardEvent }): JSX.Element {
  const answers = card.answers ?? []
  const rows = card.questions.length
    ? card.questions.map((q, qi) => ({ q: q.question, a: (answers.find((x) => x.question === q.question) ?? answers[qi])?.selected ?? [] }))
    : answers.map((a) => ({ q: a.question || a.header, a: a.selected }))
  return (
    <section className={`qcard done is-${card.estado}`} data-question-id={card.id} aria-label="Pergunta do agente">
      <div className="qcard-head">
        <IconHelp size={14} />
        <strong>{quemPede(card)} perguntou</strong>
        <span className="qcard-tag">
          {card.estado === 'respondida' && <IconCheck size={11} />}
          {STATUS[card.estado]}
        </span>
      </div>
      <ul className="qcard-recap">
        {rows.map((r, i) => (
          <li key={i}>
            <span className="qcard-recap-q">{r.q}</span>
            <span className="qcard-recap-a">{r.a.length ? r.a.join(', ') : '—'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function QuestionOpen({ card, onAnswer, onCancel, onActivity, tts, useDictation = noDictation, onError, title }: QuestionCardProps): JSX.Element {
  const questions = card.questions
  // Por pergunta: as opções marcadas (escolha única guarda uma) e o texto do "Outro…".
  const [picked, setPicked] = useState<string[][]>(() => questions.map(() => []))
  const [other, setOther] = useState<string[]>(() => questions.map(() => ''))
  const [sent, setSent] = useState(false)

  // Ditado no "Outro…": o texto vai para a pergunta do clique no microfone.
  const dictateFor = useRef(0)
  const dictation = useDictation(
    (text) => setOther((prev) => prev.map((v, i) => (i === dictateFor.current ? (v.trim() ? `${v.trim()} ${text}` : text) : v))),
    (msg) => onError?.(msg)
  )

  const toggle = (qi: number, label: string, multi: boolean): void => {
    setPicked((prev) =>
      prev.map((cur, i) => {
        if (i !== qi) return cur
        if (multi) return cur.includes(label) ? cur.filter((l) => l !== label) : [...cur, label]
        return cur[0] === label ? [] : [label]
      })
    )
  }
  const dictate = (qi: number): void => {
    if (!dictation) return
    if (!dictation.recording) {
      dictateFor.current = qi
      if (!picked[qi]?.includes(OTHER)) toggle(qi, OTHER, questions[qi].multiSelect)
    }
    dictation.toggle()
  }

  // Cada pergunta está respondida com uma opção (ou o texto do "Outro…").
  const resolved = (qi: number): string[] => {
    const labels = (picked[qi] ?? []).filter((l) => l !== OTHER)
    const text = (other[qi] ?? '').trim()
    return picked[qi]?.includes(OTHER) && text ? [...labels, text] : labels
  }
  const ready = questions.length > 0 && questions.every((_, qi) => resolved(qi).length > 0)

  const settle = (r: void | Promise<unknown>): void => {
    setSent(true)
    if (r && typeof (r as Promise<unknown>).then === 'function') (r as Promise<unknown>).catch(() => setSent(false))
  }
  const submit = (): void => {
    if (!ready || sent) return
    settle(onAnswer(questions.map((q, qi) => ({ header: q.header, question: q.question, selected: resolved(qi) }))))
  }

  const speakId = (qi: number): string => `${card.id}:q${qi}`
  return (
    <section
      className={`qcard${card.livre ? ' livre' : ''}`}
      data-question-id={card.id}
      data-open="true"
      aria-label="Pergunta do agente"
      onPointerDown={card.livre ? undefined : onActivity}
    >
      <div className="qcard-head">
        <IconHelp size={14} />
        <strong>{title ?? `${quemPede(card)} pergunta`}</strong>
        <span className="qcard-tag">{card.livre ? 'Sem pressa — o agente segue trabalhando' : 'O agente espera sua resposta'}</span>
      </div>
      {questions.map((q, qi) => {
        const isOther = !!picked[qi]?.includes(OTHER)
        const speaking = tts?.speakingId === speakId(qi)
        return (
          <div key={qi} className="qcard-block" role="group" aria-label={q.header || q.question}>
            {q.header && <span className="qcard-chip">{q.header}</span>}
            <div className="qcard-text-row">
              <p className="qcard-text">
                {q.question}
                {q.multiSelect && <span className="qcard-hint"> · pode marcar mais de uma</span>}
              </p>
              {tts && (
                <button
                  type="button"
                  className={`msg-speak${speaking ? ' active' : ''}`}
                  onClick={() => tts.onToggleSpeak(speakId(qi), questionSpeechText(q))}
                  data-tip={speaking ? 'Parar leitura' : 'Ler pergunta e opções'}
                >
                  {speaking ? <IconStopSmall size={14} /> : <IconSpeaker size={15} />}
                  {speaking ? 'Parar' : 'Ouvir'}
                </button>
              )}
            </div>
            <div className="qcard-options">
              {q.options.map((op) => {
                const on = !!picked[qi]?.includes(op.label)
                return (
                  <button
                    key={op.label}
                    type="button"
                    aria-pressed={on}
                    disabled={sent}
                    className={`qcard-option${on ? ' selected' : ''}`}
                    onClick={() => toggle(qi, op.label, q.multiSelect)}
                  >
                    <span className="qcard-option-label">{op.label}</span>
                    {op.description && <span className="qcard-option-desc">{op.description}</span>}
                  </button>
                )
              })}
              <button
                type="button"
                aria-pressed={isOther}
                disabled={sent}
                className={`qcard-option${isOther ? ' selected' : ''}`}
                onClick={() => toggle(qi, OTHER, q.multiSelect)}
              >
                <span className="qcard-option-label">Outro…</span>
                <span className="qcard-option-desc">Escrever uma resposta própria</span>
              </button>
            </div>
            {isOther && (
              <div className="qcard-other-row">
                <textarea
                  className="qcard-other-input"
                  rows={1}
                  autoFocus
                  aria-label="Sua resposta"
                  placeholder="Sua resposta"
                  value={other[qi] ?? ''}
                  disabled={sent}
                  onChange={(e) => {
                    const v = e.currentTarget.value
                    setOther((prev) => prev.map((x, i) => (i === qi ? v : x)))
                  }}
                  onKeyDown={(e) => {
                    // Como no compositor: Enter responde, Shift+Enter quebra a linha.
                    if (e.key !== 'Enter' || e.shiftKey) return
                    e.preventDefault()
                    submit()
                  }}
                />
                {dictation && (
                  <button
                    type="button"
                    className={`qcard-mic${dictation.recording && dictateFor.current === qi ? ' recording' : ''}`}
                    disabled={sent || dictation.busy || (dictation.recording && dictateFor.current !== qi)}
                    onClick={() => dictate(qi)}
                    aria-label={dictation.recording ? 'Parar e transcrever' : 'Falar a resposta'}
                    data-tip={dictation.recording ? 'Parar e transcrever' : 'Falar a resposta'}
                  >
                    {dictation.recording && dictateFor.current === qi ? <IconStopSmall size={14} /> : <IconMic size={15} />}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      <div className="qcard-actions">
        <button
          type="button"
          className="qcard-btn"
          disabled={sent}
          onClick={() => settle(onCancel())}
          data-tip={card.livre ? 'Fecha a pergunta; o agente segue com o que já assumiu' : 'O agente segue sem a sua resposta'}
        >
          Cancelar
        </button>
        <button type="button" className="qcard-btn primary" disabled={!ready || sent} onClick={submit}>
          {sent ? 'Enviando…' : 'Responder'}
        </button>
      </div>
      {!card.livre && <CountdownBar deadline={card.deadline} />}
    </section>
  )
}
