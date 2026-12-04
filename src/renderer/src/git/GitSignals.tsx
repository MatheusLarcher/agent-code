import { useEffect, useRef } from 'react'
import { openGitSave } from './gitDialogs'
import { IconGitDot, IconGitDown, IconGitUp } from './GitIcons'
import { refreshGitState, useGitState } from './gitStatusStore'
import { tipAhead, tipBehind, tipDirty } from './gitTexts'
import './git.css'

/**
 * Os sinais ●N ↑N ↓N na linha do projeto (tela A do mockup). Sinal com zero
 * some; pasta sem git, git ausente ou erro não mostram nada.
 */

interface Props {
  cwd: string
  /** Alguma conversa do projeto com turno em andamento. */
  busy: boolean
  /** Projeto expandido na lista. */
  open: boolean
}

/** Chama `fn` quando `value` passa de true para false (fim de turno) ou de false para true (expandiu). */
function useEdge(value: boolean, when: 'rise' | 'fall', fn: () => void): void {
  const prev = useRef(value)
  useEffect(() => {
    const was = prev.current
    prev.current = value
    if (when === 'rise' ? !was && value : was && !value) fn()
  }, [value])
}

export function GitSignals({ cwd, busy, open }: Props): JSX.Element | null {
  const state = useGitState(cwd)
  useEdge(open, 'rise', () => refreshGitState(cwd))
  useEdge(busy, 'fall', () => refreshGitState(cwd))
  if (state?.kind !== 'repo') return null
  const { changed, ahead, behind } = state
  if (!changed && !ahead && !behind) return null
  return (
    <span className="git-state">
      {changed > 0 && (
        <button type="button" className="gs dirty" data-tip={tipDirty(changed)} aria-label={tipDirty(changed)} onClick={() => openGitSave(cwd)}>
          <IconGitDot />
          {changed}
        </button>
      )}
      {ahead > 0 && (
        <button type="button" className="gs up" data-tip={tipAhead(ahead)} aria-label={tipAhead(ahead)} onClick={() => openGitSave(cwd)}>
          <IconGitUp />
          {ahead}
        </button>
      )}
      {behind > 0 && (
        // Baixar chega com a conta do GitHub (próximo prompt): por ora só informa.
        <button type="button" className="gs down" aria-disabled="true" data-tip={tipBehind(behind, busy)} aria-label={tipBehind(behind, busy)}>
          <IconGitDown />
          {behind}
        </button>
      )}
    </span>
  )
}
