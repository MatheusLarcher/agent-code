/**
 * Enquanto um login do Claude espera o navegador (cartão "Conectar conta",
 * login automático da conversa ou "Adicionar conta"), oferece colar o código
 * da página "Código de autenticação". O retorno automático pelo navegador
 * continua valendo: se ele voltar sozinho, o painel some.
 */
import { useEffect, useRef, useState } from 'react'
import type { ClaudeLoginState } from '@shared/claudeLogin'
import './claudeLoginCode.css'

type View = 'hidden' | 'waiting' | 'sending' | 'rejected'

export function ClaudeLoginCodePanel(): JSX.Element | null {
  const [view, setView] = useState<View>('hidden')
  const [code, setCode] = useState('')
  const [url, setUrl] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const api = window.api
    if (!api?.onAuthLoginState) return undefined
    const apply = (state: ClaudeLoginState): void => {
      setError(null)
      setUrl(state.url)
      if (state.active) {
        setView((v) => (v === 'sending' ? v : 'waiting'))
        return
      }
      setCode('')
      setView(state.codeRejected ? 'rejected' : 'hidden')
    }
    const off = api.onAuthLoginState(apply)
    void api.authLoginStateNow?.().then((s) => { if (s.active) apply(s) }, () => undefined)
    return off
  }, [])

  if (view === 'hidden') return null

  const submit = async (): Promise<void> => {
    if (!code.trim() || view === 'sending') return
    setError(null)
    setView('sending')
    const r = await window.api.authLoginCode(code).catch(() => ({ ok: false as const, reason: 'no-login' as const }))
    if (r.ok) return // o resultado chega pelo estado do login
    setView('waiting')
    setError(r.reason === 'invalid'
      ? 'Isso não parece o código completo. Use o botão "Copiar código" da página e cole aqui de novo.'
      : 'O login já terminou. Clique em Conectar de novo para gerar outro código.')
    input.current?.focus()
  }

  return (
    <section className="claude-code-panel" aria-labelledby="claude-code-title">
      <h4 id="claude-code-title">Entrar no Claude</h4>
      {view === 'rejected' ? (
        <>
          <p className="claude-code-error" role="alert">
            O código não foi aceito. Ele vale uma vez só e expira rápido: clique em Conectar de novo para gerar outro.
          </p>
          <div className="claude-code-actions">
            <button type="button" className="btn" onClick={() => setView('hidden')}>Fechar</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <p>Se o navegador mostrou um <b>Código de autenticação</b>, copie e cole aqui. Se ele voltou sozinho para o app, não precisa fazer nada.</p>
          {url && <p>O navegador não abriu? <a href={url} target="_blank" rel="noreferrer">Abrir a página de login</a></p>}
          <input
            ref={input}
            type="text"
            aria-label="Código de autenticação"
            placeholder="Cole o código aqui"
            autoComplete="off"
            spellCheck={false}
            value={code}
            disabled={view === 'sending'}
            onChange={(e) => setCode(e.target.value)}
          />
          {error && <p className="claude-code-error" role="alert">{error}</p>}
          <div className="claude-code-actions">
            <button type="button" className="btn ghost" disabled={view === 'sending'} onClick={() => void window.api.authLoginCancel?.().catch(() => undefined)}>
              Cancelar login
            </button>
            <button type="submit" className="btn primary" disabled={!code.trim() || view === 'sending'}>
              {view === 'sending' ? 'Conferindo…' : 'Entrar'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
