import { useContext, useState } from 'react'
import { GithubDialog } from '../github/GithubDialog'
import { plataformaDaTela } from '../plataforma'
import { UiContext, useUI } from '../ui/UiProvider'
import { BranchPanel } from './BranchPanel'
import { useBranchNews } from './branchStore'
import { closeGitDialog, openGitBranches, useGitDialog } from './gitDialogs'
import { GitNetworkDialog } from './GitNetworkDialog'
import { IconGitAlert, IconGitSpin, IconGitX } from './GitIcons'
import { GitSaveDialog } from './GitSaveDialog'
import { refreshVisibleGitStates } from './gitStatusStore'
import './git.css'

/**
 * As janelas do git, montadas uma vez no App. Quem abre (sinais da lista,
 * botões do topo) só chama openGitSave/openGitInstall (gitDialogs.ts).
 */

interface Props {
  /** Projeto ocupado: turno em andamento ou subagente em segundo plano. */
  busyFor: (cwd: string) => boolean
  /** Conta Claude com folga para pedir a mensagem ao modelo. */
  allowLlm: () => boolean
  /** Conversa ativa (a sugestão roda na conta dela). */
  convIdFor: (cwd: string) => string | undefined
  onAskAgent: (cwd: string, text: string) => void
}

export function GitDialogsHost({ busyFor, allowLlm, convIdFor, onAskAgent }: Props): JSX.Element | null {
  const dialog = useGitDialog()
  const ui = useContext(UiContext)
  useBranchNews((cwd, text) => ui?.notify('aviso', text, { onClick: () => openGitBranches(cwd) }))
  return (
    <>
      <GithubDialog />
      {dialog?.kind === 'branches' && <BranchPanel key={dialog.cwd} cwd={dialog.cwd} busy={busyFor(dialog.cwd)} onClose={closeGitDialog} onAskAgent={onAskAgent} />}
      {dialog?.kind === 'install' ? <GitInstallDialog onClose={closeGitDialog} /> : dialog?.kind === 'network' ? (
        <GitNetworkDialog key={`${dialog.mode}:${dialog.cwd}`} cwd={dialog.cwd} mode={dialog.mode} busy={busyFor(dialog.cwd)} onClose={closeGitDialog} onAskAgent={onAskAgent} />
      ) : dialog?.kind === 'save' ? (
        <GitSaveDialog
          key={dialog.cwd}
          cwd={dialog.cwd}
          busy={busyFor(dialog.cwd)}
          allowLlm={allowLlm()}
          convId={convIdFor(dialog.cwd)}
          onClose={closeGitDialog}
          onAskAgent={onAskAgent}
        />
      ) : null}
    </>
  )
}

/** Tela F: falta instalar o git. */
export function GitInstallDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const { notify } = useUI()
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const linux = plataformaDaTela().sistema === 'linux'
  const install = async (): Promise<void> => {
    setRunning(true)
    setError(null)
    const r = await window.api.gitInstall().catch(() => ({ ok: false, message: 'Não deu para instalar o git.' }))
    setRunning(false)
    if (!r.ok) {
      setError(r.message)
      return
    }
    notify('sucesso', r.message)
    refreshVisibleGitStates()
    onClose()
  }
  return (
    <div className="modal-overlay" onClick={() => !running && onClose()}>
      <div className="modal-card git-modal narrow" role="dialog" aria-modal="true" aria-labelledby="git-install-title" onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head">
          <h3 id="git-install-title">Falta instalar o git</h3>
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={running} onClick={onClose}>
            <IconGitX />
          </button>
        </div>
        <div className="git-modal-body">
          <p className="strong">O git é o programa que guarda o histórico dos seus projetos. O Agent Code precisa dele para salvar, enviar e baixar.</p>
          <p>A instalação leva cerca de um minuto. {linux ? 'O sistema pode pedir sua senha.' : 'O Windows pode pedir sua permissão.'}</p>
          {error && <div className="git-banner err" role="alert"><IconGitAlert /><div>{error}</div></div>}
        </div>
        <div className="git-modal-foot">
          <button type="button" className="git-btn ghost" disabled={running} onClick={onClose}>Agora não</button>
          <button type="button" className="git-btn primary" disabled={running} onClick={() => void install()}>
            {running ? <><IconGitSpin size={15} />Instalando…</> : 'Instalar o git'}
          </button>
        </div>
      </div>
    </div>
  )
}
