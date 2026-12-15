import { useContext, useEffect, useRef, useState } from 'react'
import type { GitNetworkResult } from '@shared/gitNetwork'
import { IconCheck } from '../components/Icons'
import { openGithubDialog } from '../github/githubStore'
import { UiContext } from '../ui/UiProvider'
import { gitWork, openGitNetwork } from './gitDialogs'
import { IconGitAlert, IconGitSpin, IconGitX } from './GitIcons'
import { askAgentNetwork, networkCounts, networkFailureText, safeNetworkFiles } from './gitNetworkTexts'
import { refreshGitState } from './gitStatusStore'
import { useGitModalFocus } from './useGitModalFocus'
import './git.css'

export function GitNetworkFailure({ result }: { result: GitNetworkResult }): JSX.Element {
  return <>
    <div className="git-banner" role="alert"><IconGitAlert /><div>{networkFailureText(result)}</div></div>
    {(result.code === 'local-changes' || result.code === 'diverged') && <p>Nada foi alterado ao tentar baixar. O agente pode juntar as duas versões sem perder o que você fez.</p>}
    {safeNetworkFiles(result).length > 0 && <><p className="strong">Arquivos envolvidos:</p><ul className="git-network-files">{safeNetworkFiles(result).map((path, i) => <li key={i}>{path}</li>)}</ul></>}
    <p>{networkCounts(result)}</p>
  </>
}

interface Props { cwd: string; mode: 'push' | 'pull'; busy: boolean; onClose(): void; onAskAgent(cwd: string, text: string): void }
export function GitNetworkDialog({ cwd, mode, busy, onClose, onAskAgent }: Props): JSX.Element {
  const [pending, setPending] = useState(mode === 'pull')
  const [result, setResult] = useState<GitNetworkResult | null>(null)
  const active = useRef(false)
  const mounted = useRef(true)
  const notify = useContext(UiContext)?.notify
  // Fechar durante a operação só esconde a janela: ela continua e avisa no fim.
  const card = useGitModalFocus(false, onClose)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const run = async (action: 'push' | 'pull'): Promise<void> => {
    if (active.current) return
    if (action === 'pull' && busy) { setPending(false); setResult({ ok: false, code: 'busy' }); return }
    active.current = true
    setPending(true)
    setResult(null)
    const response = await gitWork(cwd, action === 'pull' ? 'Baixando atualizações (pull)…' : 'Enviando para o GitHub (push)…', () => action === 'push' ? window.api.gitPush(cwd) : window.api.gitPull(cwd)).catch((): GitNetworkResult => ({ ok: false, code: 'operation-failed' }))
    refreshGitState(cwd)
    active.current = false
    if (mounted.current) { setResult(response); setPending(false) }
    else if (response.ok) notify?.('sucesso', action === 'pull' ? 'Atualizações baixadas.' : 'Salvamentos enviados.')
    else notify?.('erro', networkFailureText(response), { onClick: () => openGitNetwork(cwd, action) })
  }
  useEffect(() => { if (mode === 'pull') void run('pull') }, [])
  const ask = (): void => { if (!result) return; onClose(); onAskAgent(cwd, askAgentNetwork(result, mode)) }
  const connect = (): void => { onClose(); openGithubDialog() }
  const failed = result && !result.ok
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div ref={card} tabIndex={-1} className="modal-card git-modal narrow" role={failed ? 'alertdialog' : 'dialog'} aria-modal="true" aria-labelledby="git-network-title" aria-busy={pending} onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head"><h3 id="git-network-title">{failed ? mode === 'pull' ? 'Não deu para baixar as atualizações (pull)' : 'Não deu para enviar (push)' : mode === 'pull' ? 'Baixar atualizações (pull)' : 'Enviar salvamentos (push)'}</h3><button type="button" className="git-x" aria-label="Fechar" data-tip={pending ? 'Fechar e continuar em segundo plano' : 'Fechar'} onClick={onClose}><IconGitX /></button></div>
        <div className="git-modal-body">
          {pending ? <div className="git-waiting" role="status"><IconGitSpin />{mode === 'pull' ? 'Baixando atualizações (pull)…' : 'Enviando para o GitHub (push)…'}</div> : result?.ok ? <div className="git-banner ok" role="status"><IconCheck aria-hidden="true" /><div>{mode === 'pull' ? 'Atualizações baixadas.' : 'Salvamentos enviados.'}</div></div> : failed ? <GitNetworkFailure result={result} /> : <p className="strong">Enviar para o GitHub os salvamentos que já estão neste computador? Nenhum novo salvamento será criado.</p>}
        </div>
        <div className="git-modal-foot">
          <button type="button" className="git-btn ghost" onClick={onClose}>{pending ? 'Continuar em segundo plano' : result?.ok ? 'Fechar' : 'Agora não'}</button>
          {!pending && !result && mode === 'push' && <button type="button" className="git-btn primary" onClick={() => void run('push')}>Enviar (push)</button>}
          {!pending && failed && <>
            {result.code === 'connect-github' ? <button type="button" className="git-btn primary" onClick={connect}>Conectar GitHub</button> : result.code === 'push-rejected' ? <button type="button" className="git-btn" disabled={busy} data-tip={busy ? 'Espere o agente terminar para baixar.' : 'Baixar atualizações (pull)'} onClick={() => void run('pull')}>Baixar atualizações (pull)</button> : !['local-changes', 'diverged', 'busy'].includes(result.code ?? '') && <button type="button" className="git-btn" onClick={() => void run(mode)}>Tentar novamente</button>}
            <button type="button" className="git-btn primary" onClick={ask}>Pedir para o agente resolver</button>
          </>}
        </div>
      </div>
    </div>
  )
}
