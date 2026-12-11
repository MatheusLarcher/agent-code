/**
 * Pergunta/permissão viva de um destino, na cor dele. Pergunta: o mesmo cartão do
 * chat (QuestionCard — opções, várias perguntas, múltipla escolha, "Outro…",
 * Cancelar, prazo). Permissão: o que a ferramenta quer fazer, e Negar / Permitir. A
 * resposta vai com o convId DO DESTINO.
 */
import type { PermissionRequest } from '@shared/ipc'
import type { RemoteCentralQuestion } from '@shared/central'
import { questionCardOf } from '@shared/questionCard'
import { describeTool } from '@renderer/components/toolDescribe'
import { QuestionCard } from '@renderer/ui/QuestionCard'
import { useStore } from '../core/store'
import { answerDestination } from './centralActions'
import { centralUi } from './centralStore'
import { colorVar, openDestination, WaitLine } from './CentralEntries'

export function CentralQuestion({ q }: { q: RemoteCentralQuestion }): JSX.Element {
  const req = q.request
  const asks = Array.isArray(req.questions) && req.questions.length ? req.questions : null
  const busy = useStore(centralUi, (s) => !!s.busy['q:' + req.id])
  if (asks) {
    return (
      <div className="c-q c-q-card" style={colorVar(q.color)}>
        <QuestionCard
          card={questionCardOf(req)}
          live={!busy}
          title={`${q.who} pergunta`}
          onAnswer={(answers) => answerDestination(q, req, 'allow', answers)}
          onCancel={() => answerDestination(q, req, 'deny')}
        />
        {busy && <WaitLine text="respondendo…" />}
        <button type="button" className="c-open" onClick={() => openDestination({ convId: q.convId })}>abrir</button>
      </div>
    )
  }
  return (
    <div className="c-q" style={colorVar(q.color)}>
      <div className="c-who">{q.who + ' pede permissão'}</div>
      <PermissionAsk q={q} req={req} busy={busy} />
      {busy && <WaitLine text="respondendo…" />}
      <button type="button" className="c-open" onClick={() => openDestination({ convId: q.convId })}>abrir</button>
    </div>
  )
}

function PermissionAsk({ q, req, busy }: { q: RemoteCentralQuestion; req: PermissionRequest; busy: boolean }): JSX.Element {
  const input = (req.input || {}) as Record<string, unknown>
  const name = String(req.toolName || 'ferramenta')
  const info = describeTool(name, input)
  const code = [input.command, input.url, input.pattern, input.query].find((v) => typeof v === 'string' && v) as string | undefined
  return (
    <>
      <div className="c-q-title">
        quer usar <b>{/^mcp__/.test(name) ? name.replace(/^mcp__[^_]+__/, '') : info.verb}</b>
        {info.detail ? ` ${info.detail}` : ''}
      </div>
      {code && <div className="c-q-code">{code}</div>}
      {typeof input.description === 'string' && input.description && <div className="c-q-desc">{input.description}</div>}
      <div className="c-q-actions">
        <button type="button" className="c-btn" disabled={busy} onClick={() => answerDestination(q, req, 'deny')}>Negar</button>
        <button type="button" className="c-btn primary" disabled={busy} onClick={() => answerDestination(q, req, 'allow')}>Permitir</button>
      </div>
    </>
  )
}
