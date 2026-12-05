import { useEffect, useState } from 'react'
import { GITHUB_APPLICATIONS_URL } from '@shared/github'
import { GithubIcon } from './GithubIcon'
import { disconnectGithub, openGithubDialog, retryGithubStatus, useGithub } from './githubStore'
import './github.css'

export function GithubSection(): JSX.Element {
  const { status, loading, pending, error } = useGithub()
  return (
    <section className="settings-section github-section">
      <strong><GithubIcon size={16} /> GitHub</strong>
      <span className="settings-desc">
        {loading ? 'Consultando o GitHub…' : status?.connected ? `Conectado como ${status.login}.` : status && !status.configured ? 'Ainda não configurado' : 'Conecte sua conta para autorizar o Agent Code a acessar seus projetos do GitHub.'}
      </span>
      {status && !status.configured && <span className="settings-desc">Esta instalação ainda não tem a identificação do Agent Code no GitHub.</span>}
      {error && <p className="settings-desc" role="alert">{error}</p>}
      <div className="github-section-actions">
        {status?.connected ? <>
          <button type="button" className="btn ghost" disabled={pending} onClick={() => void disconnectGithub()}>Desconectar</button>
          <a href={GITHUB_APPLICATIONS_URL} target="_blank" rel="noopener noreferrer">Revogar acesso no GitHub</a>
        </> : <button type="button" className="btn" disabled={loading || pending || (status !== null && !status.configured)} onClick={status ? openGithubDialog : retryGithubStatus}>{status ? 'Conectar GitHub' : 'Tentar novamente'}</button>}
      </div>
      <CloneRootRow />
    </section>
  )
}

/** Pasta onde os projetos do GitHub são copiados (clonados). Fora do OneDrive por padrão. */
function CloneRootRow(): JSX.Element | null {
  const [root, setRoot] = useState<string | null>(null)
  useEffect(() => { void window.api.githubCloneRoot?.().then(setRoot, () => undefined) }, [])
  if (root === null) return null
  return (
    <div className="github-clone-root">
      <span className="settings-desc">Projetos do GitHub copiados para esta máquina ficam em <code>{root}</code></span>
      <button type="button" className="btn ghost" onClick={() => void window.api.githubPickCloneRoot().then((next) => { if (next) setRoot(next) }, () => undefined)}>Trocar pasta</button>
    </div>
  )
}
