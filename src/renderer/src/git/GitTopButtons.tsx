import { openGitInstall, openGitSave } from './gitDialogs'
import { IconGitDown, IconGitUp } from './GitIcons'
import { useGitState } from './gitStatusStore'
import {
  PULL_LABEL, PULL_TERM, SAVE_LABEL, SAVE_TERM, TIP_MISSING_GIT, TIP_NOTHING_TO_SAVE, TIP_PULL_UNAVAILABLE, TIP_SAVE, tipBehind
} from './gitTexts'
import './git.css'

/**
 * "Baixar (pull)" e "Salvar (commit)" no topo da conversa (tela A). Sem conta
 * do GitHub conectada (ainda não existe nesta versão), o principal é só
 * "Salvar (commit)" e o baixar fica desabilitado, com o porquê no tooltip.
 * Git ausente: os dois abrem a janela de instalar (tela F).
 */

interface Props {
  cwd: string
  busy: boolean
}

export function GitTopButtons({ cwd, busy }: Props): JSX.Element | null {
  const state = useGitState(cwd)
  if (state?.kind === 'missing-git') {
    return (
      <span className="git-top">
        <button type="button" className="git-btn" data-tip={TIP_MISSING_GIT} onClick={openGitInstall}>
          <IconGitDown size={15} />
          {PULL_LABEL} <span className="git-term">{PULL_TERM}</span>
        </button>
        <button type="button" className="git-btn primary" data-tip={TIP_MISSING_GIT} onClick={openGitInstall}>
          <IconGitUp size={15} />
          {SAVE_LABEL} <span className="git-term">{SAVE_TERM}</span>
        </button>
      </span>
    )
  }
  if (state?.kind !== 'repo') return null
  const { changed, behind } = state
  return (
    <span className="git-top">
      <button type="button" className="git-btn" disabled data-tip={behind > 0 ? tipBehind(behind, busy) : TIP_PULL_UNAVAILABLE}>
        <IconGitDown size={15} />
        {PULL_LABEL} <span className="git-term">{PULL_TERM}</span>
        {behind > 0 && <span className="git-chip">{behind}</span>}
      </button>
      <button
        type="button"
        className="git-btn primary"
        disabled={changed === 0}
        data-tip={changed === 0 ? TIP_NOTHING_TO_SAVE : TIP_SAVE}
        onClick={() => openGitSave(cwd)}
      >
        <IconGitUp size={15} />
        {SAVE_LABEL} <span className="git-term">{SAVE_TERM}</span>
        {changed > 0 && <span className="git-chip">{changed}</span>}
      </button>
    </span>
  )
}
