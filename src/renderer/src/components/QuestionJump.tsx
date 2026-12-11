/**
 * Pergunta aberta fora da vista (o usuário rolou o histórico): o aviso entre o
 * histórico e o composer leva até ela. Some quando o cartão aparece na tela.
 */
import { useContext, useEffect, useMemo, useState } from 'react'
import type { UIMessage } from '../types'
import { QuestionCardsContext } from './QuestionNote'
import { IconHelp } from './Icons'

const selectorOf = (id: string): string =>
  `[data-question-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id}"][data-open]`

export function QuestionJump({ convId, messages }: { convId?: string | null; messages: readonly UIMessage[] }): JSX.Element | null {
  const api = useContext(QuestionCardsContext)
  const openIds = useMemo(
    () => (api && convId ? messages.flatMap((m) => (m.kind === 'question' && api.isLive(convId, m) ? [m.id] : [])) : []),
    [api, convId, messages]
  )
  const key = openIds.join('|')
  // Ids dos cartões abertos que NÃO estão na tela.
  const [offscreen, setOffscreen] = useState<string[]>([])

  useEffect(() => {
    setOffscreen([])
    if (!key || typeof IntersectionObserver === 'undefined') return
    const ids = key.split('|')
    const seen = new Map<string, boolean>()
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) seen.set((en.target as HTMLElement).dataset.questionId ?? '', en.isIntersecting)
      setOffscreen(ids.filter((id) => seen.get(id) === false))
    })
    // Depois do render: o cartão novo já está no DOM.
    const t = setTimeout(() => {
      for (const id of ids) {
        const el = document.querySelector(selectorOf(id))
        if (el) io.observe(el)
      }
    }, 0)
    return () => {
      clearTimeout(t)
      io.disconnect()
    }
  }, [key])

  if (offscreen.length === 0) return null
  const go = (): void => {
    const el = document.querySelector<HTMLElement>(selectorOf(offscreen[0]))
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }
  return (
    <button type="button" className="qcard-jump" onClick={go}>
      <IconHelp size={15} />
      <span>{offscreen.length > 1 ? `${offscreen.length} perguntas esperando sua resposta — ver` : 'O agente fez uma pergunta — ver'}</span>
    </button>
  )
}
