import { useCallback, useEffect, useRef } from 'react'

/**
 * Mede a caixa de digitação e grava a altura em `--sob-composer` no painel do
 * chat: o CSS estende a lista de mensagens por baixo dela, esmaecendo, para dar a
 * impressão de que a conversa continua para baixo. Devolve o ref do painel.
 */
export function useSobComposer(ativo: boolean): (el: HTMLElement | null) => void {
  const painel = useRef<HTMLElement | null>(null)
  const obs = useRef<ResizeObserver | null>(null)

  const medir = useCallback((): void => {
    const el = painel.current
    if (!el) return
    const composer = el.querySelector<HTMLElement>(':scope > .composer')
    el.style.setProperty('--sob-composer', `${ativo && composer ? composer.offsetHeight : 0}px`)
  }, [ativo])

  const ref = useCallback(
    (el: HTMLElement | null): void => {
      obs.current?.disconnect()
      obs.current = null
      painel.current = el
      if (!el) return
      medir()
      const composer = el.querySelector<HTMLElement>(':scope > .composer')
      if (!ativo || !composer || typeof ResizeObserver === 'undefined') return
      obs.current = new ResizeObserver(medir)
      obs.current.observe(composer)
    },
    [ativo, medir]
  )

  useEffect(() => () => obs.current?.disconnect(), [])
  return ref
}
