/**
 * Permissão de ferramenta pendente na conversa aberta (o `permission` do retrato):
 * Negar / Permitir uma vez / Sempre permitir, com a barra da contagem regressiva
 * até a auto-resolução do PC (7 min). A resposta vai por `POST /api/permission-respond`;
 * respondido no PC, o pedido some do retrato e o modal fecha sozinho. Pergunta
 * (AskUserQuestion) não abre modal: é o cartão no chat (PhoneQuestionCard).
 */
import { useEffect, useRef, useState } from 'react'
import type { PermissionRequest, PermissionResponse } from '@shared/ipc'
import { quemPede } from '@shared/permissionOrigin'
import { client, toast } from '../app/runtime'
import { errorText, statusOf } from '../core/net'
import { useStore } from '../core/store'

export function PermissionModal(): JSX.Element | null {
  const convId = useStore(client.store, (s) => s.convId)
  const req = useStore(client.store, (s) => s.conversations.find((c) => c.id === s.convId)?.permission ?? null)
  const [answered, setAnswered] = useState<string | null>(null)
  if (!req || !convId || answered === req.id || req.questions?.length) return null
  const respond = (res: Omit<PermissionResponse, 'id'>): void => {
    setAnswered(req.id)
    client.permissionRespond(convId, { id: req.id, ...res }).catch((err) => {
      if (statusOf(err) === 409) return
      setAnswered(null)
      toast('Não foi possível responder: ' + errorText(err))
    })
  }
  return (
    <div className="modal-overlay">
      <div className="modal-card perm-card">
        <Countdown key={`c${req.id}`} deadline={req.deadline} />
        <ToolAsk req={req} respond={respond} />
      </div>
    </div>
  )
}

function Countdown({ deadline }: { deadline?: number }): JSX.Element | null {
  const bar = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!deadline) return
    const total = Math.max(1, deadline - Date.now())
    const tick = (): void => {
      const remaining = Math.max(0, deadline - Date.now())
      if (bar.current) bar.current.style.transform = `scaleX(${remaining / total})`
    }
    tick()
    const t = setInterval(tick, 250)
    return () => clearInterval(t)
  }, [deadline])
  if (!deadline) return null
  return (
    <div className="perm-countdown">
      <span ref={bar} />
    </div>
  )
}

function ToolAsk({ req, respond }: { req: PermissionRequest; respond: (r: Omit<PermissionResponse, 'id'>) => void }): JSX.Element {
  const name = (req.toolName || '').replace(/^mcp__browser__/, '🌐 ').replace(/^mcp__[^_]+__/, '')
  const input = req.input || {}
  const detail = ['command', 'url', 'file_path', 'pattern', 'query'].map((k) => input[k]).find((v) => typeof v === 'string' && v) as string | undefined
  return (
    <>
      <div className="perm-body">
        <div className="perm-tool">
          <span>
            {quemPede(req)} quer executar <strong>{name}</strong>
          </span>
        </div>
        {detail && <pre className="perm-code">{detail.slice(0, 600)}</pre>}
        {typeof input.description === 'string' && input.description && <div className="perm-desc">{input.description}</div>}
      </div>
      <div className="perm-actions">
        <button type="button" className="perm-btn-deny" onClick={() => respond({ behavior: 'deny', always: false })}>Negar</button>
        <button type="button" className="perm-btn-allow" onClick={() => respond({ behavior: 'allow', always: false })}>Permitir uma vez</button>
        <button type="button" className="perm-btn-always" onClick={() => respond({ behavior: 'allow', always: true })}>Sempre permitir</button>
      </div>
    </>
  )
}
