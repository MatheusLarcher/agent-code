import { useEffect, useRef, useState } from 'react'
import { openGithubDialog } from '../github/githubStore'
import { BranchSignal } from './BranchSignal'
import { useOtherBranches } from './branchStore'
import { openGitInstall, openGitNetwork, openGitSave, useGitWorking } from './gitDialogs'
import { IconGitDown, IconGitSpin, IconGitUp } from './GitIcons'
import { useGitNetworkInfo, useGitState } from './gitStatusStore'
import {
  TIP_MISSING_GIT, TIP_PULL, TIP_PULL_BUSY, TIP_PULL_CONNECT, TIP_PULL_NO_ORIGIN, TIP_SAVE, tipBehind, tipPush
} from './gitTexts'
import './git.css'

/**
 * Git no topo da conversa, ao lado do projeto: botões pequenos (ícone + número)
 * que só aparecem quando há algo a fazer. Quando o agente começa a trabalhar e
 * há atualizações no servidor, aparece uma pergunta curta "Baixar agora?"
 * (sem LLM: só o estado do git). Git ausente: um botão discreto para instalar.
 */

interface Props {
  cwd: string
  busy: boolean
}

/** Pastas em que o usuário já disse "Agora não" nesta sessão do app. */
const dismissed = new Set<string>()

export function GitTopButtons({ cwd, busy }: Props): JSX.Element | null {
  const state = useGitState(cwd)
  const net = useGitNetworkInfo(cwd)
  const others = useOtherBranches(cwd, state)
  const working = useGitWorking(cwd)
  const [ask, setAsk] = useState(false)
  const wasBusy = useRef(busy)
  const behind = state?.kind === 'repo' ? state.behind : 0
  // O agente começou a trabalhar (ou já há atualizações ao abrir): pergunta uma vez por pasta.
  useEffect(() => {
    const started = busy && !wasBusy.current
    wasBusy.current = busy
    if (behind > 0 && !dismissed.has(cwd) && (started || !busy)) setAsk(true)
    if (behind === 0) setAsk(false)
  }, [busy, behind, cwd])

  if (state?.kind === 'missing-git') {
    return (
      <span className="git-top">
        <button type="button" className="gs" aria-label="Salvar (commit)" data-tip={TIP_MISSING_GIT} onClick={openGitInstall}>
          <IconGitUp />
        </button>
      </span>
    )
  }
  if (state?.kind !== 'repo') return null
  const { changed, ahead } = state
  const needsAccount = !!net?.github && !net.connected
  const pullOff = busy || !state.hasOrigin || !!working
  const pullTip = busy ? TIP_PULL_BUSY : !state.hasOrigin ? TIP_PULL_NO_ORIGIN : needsAccount ? TIP_PULL_CONNECT : behind > 0 ? tipBehind(behind, busy) : TIP_PULL
  const pull = (): void => (needsAccount ? openGithubDialog() : openGitNetwork(cwd, 'pull'))
  const close = (): void => { dismissed.add(cwd); setAsk(false) }
  if (!changed && !ahead && !behind && !others?.branches.length && !working) return null
  return (
    <span className="git-top">
      <BranchSignal cwd={cwd} />
      {behind > 0 && (
        <button type="button" className="gs down" aria-label="Baixar (pull)" disabled={pullOff} data-tip={pullTip} onClick={pull}>
          <IconGitDown />{behind}
        </button>
      )}
      {changed > 0 && (
        <button type="button" className="gs dirty" aria-label="Salvar (commit)" data-tip={TIP_SAVE} onClick={() => openGitSave(cwd)}>
          <IconGitUp />{changed}
        </button>
      )}
      {changed === 0 && ahead > 0 && (
        <button type="button" className="gs up" aria-label="Enviar (push)" disabled={!!working} data-tip={tipPush(ahead)} onClick={() => openGitNetwork(cwd, 'push')}>
          <IconGitUp />{ahead}
        </button>
      )}
      {working && <span className="git-ask" role="status"><IconGitSpin size={13} />{working}</span>}
      {ask && !working && (
        <span className="git-ask" role="status">
          {behind === 1 ? '1 atualização no servidor.' : `${behind} atualizações no servidor.`} Baixar antes de mexer no código?
          <button type="button" className="git-ask-yes" disabled={pullOff} data-tip={busy ? TIP_PULL_BUSY : undefined} onClick={() => { close(); pull() }}>Baixar agora</button>
          <button type="button" className="git-ask-no" onClick={close}>Agora não</button>
        </span>
      )}
    </span>
  )
}
