import { openGithubDialog } from '../github/githubStore'
import { openGitInstall, openGitNetwork, openGitSave } from './gitDialogs'
import { IconGitDown, IconGitUp } from './GitIcons'
import { useGitNetworkInfo, useGitState } from './gitStatusStore'
import {
  PULL_LABEL, PULL_TERM, SAVE_LABEL, SAVE_TERM, TIP_MISSING_GIT, TIP_NOTHING_TO_SAVE, TIP_PULL, TIP_PULL_BUSY, TIP_PULL_CONNECT, TIP_PULL_NO_ORIGIN, TIP_SAVE, tipBehind, tipPush
} from './gitTexts'
import './git.css'

/**
 * "Baixar (pull)" e "Salvar (commit)" no topo da conversa (tela A). Baixar
 * precisa de um endereço remoto; no GitHub sem conta, abre "Conectar GitHub".
 * Com o agente trabalhando, baixar fica desabilitado com o porquê.
 * Git ausente: os dois abrem a janela de instalar (tela F).
 */

interface Props {
  cwd: string
  busy: boolean
}

export function GitTopButtons({ cwd, busy }: Props): JSX.Element | null {
  const state = useGitState(cwd)
  const net = useGitNetworkInfo(cwd)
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
  const needsAccount = !!net?.github && !net.connected
  const pullOff = busy || !state.hasOrigin
  const pullTip = busy ? TIP_PULL_BUSY : !state.hasOrigin ? TIP_PULL_NO_ORIGIN : needsAccount ? TIP_PULL_CONNECT : behind > 0 ? tipBehind(behind, busy) : TIP_PULL
  return (
    <span className="git-top">
      <button type="button" className="git-btn" disabled={pullOff} data-tip={pullTip} onClick={() => (needsAccount ? openGithubDialog() : openGitNetwork(cwd, 'pull'))}>
        <IconGitDown size={15} />
        {PULL_LABEL} <span className="git-term">{PULL_TERM}</span>
        {behind > 0 && <span className="git-chip">{behind}</span>}
      </button>
      {changed === 0 && state.ahead > 0 ? (
        <button type="button" className="git-btn primary" data-tip={tipPush(state.ahead)} onClick={() => openGitNetwork(cwd, 'push')}>
          <IconGitUp size={15} />
          Enviar <span className="git-term">(push)</span>
          <span className="git-chip">{state.ahead}</span>
        </button>
      ) : (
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
      )}
    </span>
  )
}
