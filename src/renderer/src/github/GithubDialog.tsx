import { useEffect, useRef, useState } from 'react'
import { GITHUB_APPLICATIONS_URL, GITHUB_DEVICE_URL, type GithubAutoFallback } from '@shared/github'
import { IconCheck, IconCopy, IconExternal } from '../components/Icons'
import { IconGitAlert, IconGitSpin, IconGitX } from '../git/GitIcons'
import { GithubIcon } from './GithubIcon'
import { closeGithubDialog, disconnectGithub, retryGithubStatus, startGithubLogin, useGithub } from './githubStore'
import '../git/git.css'
import './github.css'

const fallbackText: Record<GithubAutoFallback, string> = {
  'no-bridge': 'O controle do Chrome não está disponível. Cole o código no GitHub para continuar.',
  'not-logged-in': 'Entre na sua conta no site do GitHub e cole o código para continuar.',
  'name-mismatch': 'Não foi possível confirmar o nome do aplicativo. Confira se é o Agent Code antes de autorizar no GitHub.',
  timeout: 'A autorização pelo Chrome demorou demais. Cole o código no GitHub para continuar.',
  error: 'Não foi possível autorizar pelo Chrome. Cole o código no GitHub para continuar.'
}

export const GITHUB_CONSENT = 'Vou entrar no GitHub pelo seu Chrome e autorizar o Agent Code a ler e salvar nos seus projetos'
const permission = 'O Agent Code vai poder ver e alterar os seus projetos do GitHub, inclusive os privados. Sua senha não passa pelo app, e você pode desconectar quando quiser.'

/** The host stays mounted; closing is explicit so only our own flow is cancelled. */
export function GithubDialog(): JSX.Element | null {
  const { open, status, login, loading, pending, error } = useGithub()
  const [copied, setCopied] = useState(false)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState(false)
  const [now, setNow] = useState(Date.now())
  const card = useRef<HTMLDivElement>(null)
  const code = login.phase === 'code' ? login : null
  const connected = status?.connected || login.phase === 'connected'
  const loginName = login.phase === 'connected' ? login.login : status?.login
  const busy = pending || copying
  const expired = login.phase === 'expired' || !!(code && now >= code.expiresAt)

  useEffect(() => { setCopied(false); setCopyError(false) }, [code?.userCode, open])
  useEffect(() => {
    if (!open || !code) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [open, code?.expiresAt])
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    card.current?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!busy) void closeGithubDialog()
      }
      if (event.key !== 'Tab') return
      const elements = card.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')
      if (!elements?.length) { event.preventDefault(); return }
      const first = elements[0]
      const last = elements[elements.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === card.current)) {
        event.preventDefault(); last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === card.current)) {
        event.preventDefault(); first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, busy])

  if (!open) return null
  const copy = async (): Promise<void> => {
    if (!code || expired || busy) return
    setCopying(true)
    setCopyError(false)
    try { await navigator.clipboard.writeText(code.userCode); setCopied(true) }
    catch { setCopyError(true) }
    finally { setCopying(false) }
  }
  const close = (): void => { if (!busy) void closeGithubDialog() }
  const showConsent = !connected && !loading && status?.configured && !code && login.phase !== 'starting'

  return (
    <div className="modal-overlay github-overlay" onClick={close}>
      <div ref={card} tabIndex={-1} className="modal-card git-modal narrow github-dialog" role="dialog" aria-modal="true" aria-labelledby="github-title" aria-busy={busy} onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head">
          <GithubIcon /><h3 id="github-title">Conectar GitHub</h3>
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={busy} onClick={close}><IconGitX /></button>
        </div>
        <div className="git-modal-body">
          {error && (connected || login.phase !== 'error') && <div className="git-banner err" role="alert"><IconGitAlert /><div>{error}</div></div>}
          {loading ? <div className="git-waiting" role="status"><IconGitSpin />Consultando o GitHub…</div> : connected ? (
            <>
              <div className="git-banner github-connected" role="status"><IconCheck aria-hidden="true" /><div><b>Conectado como {loginName}.</b><br />Sua conta do GitHub está conectada ao Agent Code.</div></div>
              <p>Desconectar remove o acesso salvo neste computador. Para revogar a autorização no GitHub, <a href={GITHUB_APPLICATIONS_URL} target="_blank" rel="noopener noreferrer">revogue o acesso ao Agent Code<IconExternal size={13} aria-hidden="true" /></a>.</p>
            </>
          ) : !status?.configured ? (
            <><p className="strong">Ainda não configurado</p><p>{status ? 'Esta instalação ainda não tem a identificação do Agent Code no GitHub. A conexão ficará disponível quando ela for configurada.' : 'Não foi possível consultar a configuração. Tente novamente.'}</p></>
          ) : expired ? (
            <div className="git-banner" role="status"><IconGitAlert /><div>O código venceu. Gere um novo código para conectar.</div></div>
          ) : code ? (
            <>
              <ol className="github-steps">
                <li><div><b>Copie este código</b><div className="github-code-row"><span className="github-code">{code.userCode}</span><button type="button" className="git-btn" disabled={busy} onClick={() => void copy()}><IconCopy size={15} aria-hidden="true" />{copied ? 'Copiado' : 'Copiar'}</button><span className="github-copy-status" role="status">{copied ? 'Código copiado.' : ''}</span></div>{copyError && <p role="alert">Não foi possível copiar. Selecione o código e copie manualmente.</p>}</div></li>
                <li><div><b>Cole o código no site do GitHub</b><div className="github-code-row"><a className="git-btn primary" href={GITHUB_DEVICE_URL} target="_blank" rel="noopener noreferrer"><IconExternal size={15} aria-hidden="true" />Abrir o GitHub</a></div></div></li>
                <li><div><b>Volte para cá</b><div className="git-waiting" role="status"><IconGitSpin />{code.auto === 'trying' ? 'Tentando autorizar pelo seu Chrome…' : `Esperando você confirmar no site… o código vale por mais ${Math.max(1, Math.ceil((code.expiresAt - now) / 60000))} min.`}</div></div></li>
              </ol>
              {code.auto === 'manual' && <p>{code.fallback ? fallbackText[code.fallback] : 'Cole o código e autorize o Agent Code no site do GitHub.'}</p>}
              <p className="github-permission">{permission}</p>
            </>
          ) : login.phase === 'starting' ? (
            <div className="git-waiting" role="status"><IconGitSpin />Preparando a conexão com o GitHub…</div>
          ) : login.phase === 'denied' ? (
            <div className="git-banner" role="status"><IconGitAlert /><div>Você não autorizou o acesso no GitHub. Se quiser conectar, tente novamente.</div></div>
          ) : login.phase === 'error' ? (
            <div className="git-banner err" role="alert"><IconGitAlert /><div>{login.message}</div></div>
          ) : null}
          {showConsent && <><p className="strong">{GITHUB_CONSENT}</p>{!status?.autoAvailable && <p>O controle do Chrome não está disponível. Você vai copiar um código e autorizar o Agent Code no site do GitHub.</p>}<p className="github-permission">{permission}</p></>}
        </div>
        <div className="git-modal-foot">
          {connected ? <><button type="button" className="git-btn ghost left" disabled={busy} onClick={() => void disconnectGithub()}>Desconectar</button><button type="button" className="git-btn primary" disabled={busy} onClick={close}>Fechar</button></> : <>
            <button type="button" className="git-btn ghost" disabled={busy} onClick={close}>{code || login.phase === 'starting' ? 'Cancelar' : 'Agora não'}</button>
            {!loading && !status && <button type="button" className="git-btn" disabled={busy} onClick={retryGithubStatus}>Tentar novamente</button>}
            {showConsent && <button type="button" className="git-btn primary" disabled={busy} onClick={() => void startGithubLogin()}>{expired ? 'Gerar novo código' : login.phase === 'denied' || login.phase === 'error' ? 'Tentar novamente' : 'Conectar GitHub'}</button>}
            {expired && code && <button type="button" className="git-btn primary" disabled={busy} onClick={() => void startGithubLogin()}>Gerar novo código</button>}
          </>}
        </div>
      </div>
    </div>
  )
}
