import { useEffect, useRef } from 'react'
import { IconFolder } from '../../components/Icons'
import { GithubIcon } from '../GithubIcon'
import { closeProjectOrigin, openGithubRepos, useProjectOrigin } from './projectOrigin'
import './githubRepos.css'

/** Tela D: o "+" de Projetos oferece "Pasta desta máquina" e "Projeto do GitHub (repositório)". */
export function ProjectOriginMenu({ onPickFolder }: { onPickFolder(): void }): JSX.Element | null {
  const { menu } = useProjectOrigin()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return undefined
    const previous = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const onKey = (e: KeyboardEvent): void => {
      const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
      const i = items.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeProjectOrigin() }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
      } else if (e.key === 'Tab') closeProjectOrigin()
    }
    const onDown = (e: MouseEvent): void => { if (!ref.current?.contains(e.target as Node)) closeProjectOrigin() }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
      if (previous?.isConnected) previous.focus()
    }
  }, [menu])
  if (!menu) return null
  return (
    <div ref={ref} className="origin-menu" role="menu" aria-label="Abrir um projeto" style={{ left: menu.left, top: menu.top }}>
      <button type="button" role="menuitem" onClick={() => { closeProjectOrigin(); onPickFolder() }}>
        <IconFolder size={17} />
        <span>Pasta desta máquina<small>Escolher uma pasta do computador</small></span>
      </button>
      <button type="button" role="menuitem" onClick={openGithubRepos}>
        <GithubIcon size={17} />
        <span>Projeto do GitHub <span className="git-term">(repositório)</span><small>Copiar para esta máquina e abrir</small></span>
      </button>
    </div>
  )
}
