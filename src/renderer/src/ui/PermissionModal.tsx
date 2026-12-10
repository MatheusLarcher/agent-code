import { useEffect } from 'react'
import type { PermissionRequest } from '@shared/ipc'
import { quemPede } from '@shared/permissionOrigin'
import { BotaoSegurar } from './BotaoSegurar'
import { CountdownBar } from './CountdownBar'
import { resumoPermissao } from './permissaoResumo'

interface Props {
  request: PermissionRequest
  onRespond: (behavior: 'allow' | 'deny', always: boolean) => void
}

/**
 * Tool-permission request shown as a styled modal (replaces the old inline card).
 * Com resumo (ferramentas do 2Dev): o título é a ação, os campos vêm em lista e há um só botão
 * de aceite, "Confirmar" ou "segure para confirmar"; nunca "Sempre permitir", porque cada ação
 * do 2Dev pede confirmação própria. Sem resumo: o pedido genérico de sempre.
 */
export function PermissionModal({ request, onRespond }: Props): JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onRespond('deny', false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onRespond])

  const niceName = request.toolName.replace(/^mcp__[^_]+__/, '')
  const resumo = resumoPermissao(request)

  return (
    <div className="modal-overlay" onClick={() => onRespond('deny', false)}>
      <div
        className="modal-card permission-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal-title">{resumo ? `${resumo.acao}?` : 'Permitir ferramenta'}</h3>
        {resumo ? (
          resumo.campos.length > 0 && (
            <dl className="permission-resumo">
              {resumo.campos.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )
        ) : (
          <>
            <p className="modal-message">
              {quemPede(request)} quer executar <strong>{niceName}</strong>.
            </p>
            <pre className="modal-pre">{JSON.stringify(request.input, null, 2).slice(0, 800)}</pre>
          </>
        )}
        <div className="modal-actions">
          {resumo ? (
            <>
              <button className="btn ghost" onClick={() => onRespond('deny', false)}>
                Recusar
              </button>
              {resumo.segurar ? (
                <BotaoSegurar autoFocus onConfirmar={() => onRespond('allow', false)} />
              ) : (
                <button className="btn primary" autoFocus onClick={() => onRespond('allow', false)}>
                  Confirmar
                </button>
              )}
            </>
          ) : (
            <>
              <button className="btn ghost" onClick={() => onRespond('deny', false)}>
                Negar
              </button>
              <button className="btn" onClick={() => onRespond('allow', false)}>
                Permitir uma vez
              </button>
              <button className="btn primary" autoFocus onClick={() => onRespond('allow', true)}>
                Sempre permitir
              </button>
            </>
          )}
        </div>
        <CountdownBar deadline={request.deadline} />
      </div>
    </div>
  )
}
