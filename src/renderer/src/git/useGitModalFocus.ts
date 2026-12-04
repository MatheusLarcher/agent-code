import { useEffect, useRef } from 'react'

/** Shared keyboard contract for Git dialogs: initial/return focus, Tab trap, Escape. */
export function useGitModalFocus(busy: boolean, close: () => void): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef({ busy, close })
  latest.current = { busy, close }
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopImmediatePropagation()
        if (!latest.current.busy) latest.current.close()
      }
      if (event.key !== 'Tab') return
      const list = ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]')
      if (!list?.length) { event.preventDefault(); return }
      const first = list[0], last = list[list.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) {
        event.preventDefault(); first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true); if (previous?.isConnected) previous.focus() }
  }, [])
  return ref
}
