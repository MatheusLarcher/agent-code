import { parseBoardTurnEndReason, type BoardChecklistItem, type BoardItem, type BoardItemStatus, type BoardUso } from '../../../shared/ipc'
import './pedidoProgresso.css'

/** Quantos próximos passos o cartão lista antes do "+ N". */
const PROXIMOS = 3

/** O anel do cartão de pedido: feitos/total, cor pelo status; concluído vira ✓. */
export function PedidoAnel({ checklist, status }: { checklist: readonly BoardChecklistItem[]; status: BoardItemStatus }): JSX.Element {
  const total = checklist.length
  const feitos = checklist.filter((i) => i.status === 'completed').length
  const pct = total > 0 ? Math.round((feitos / total) * 100) : 0
  return (
    <span className={`pedido-anel ${status}`} role="img" aria-label={`${feitos} de ${total} passos`} style={{ ['--pct' as string]: `${pct}%` }}>
      <span className="pedido-anel-miolo">{status === 'completed' ? '✓' : `${feitos}/${total}`}</span>
    </span>
  )
}

/** O corpo do cartão de pedido: o passo de agora, os próximos e o que falta. */
export function PedidoProgresso({
  checklist,
  status,
  falta
}: {
  checklist: readonly BoardChecklistItem[]
  status: BoardItemStatus
  falta: string | null
}): JSX.Element {
  const feitos = checklist.filter((i) => i.status === 'completed').length
  if (status === 'completed') return <span className="pedido-rodape">{checklist.length} passos · concluído</span>
  const agora = checklist.find((i) => i.status === 'in_progress')
  const abertos = checklist.filter((i) => i.status === 'pending')
  const proximos = abertos.slice(0, PROXIMOS)
  return (
    <span className="pedido-corpo">
      {falta && <span className="pedido-falta">Falta: {falta}</span>}
      {agora && <span className="pedido-agora">Agora: {agora.texto}</span>}
      {proximos.map((i) => (
        <span key={i.id} className="pedido-passo">
          <span className="pedido-caixa" aria-hidden="true" />
          {i.texto}
        </span>
      ))}
      {abertos.length > proximos.length && <span className="pedido-rodape">+ {abertos.length - proximos.length} passos</span>}
      {feitos > 0 && <span className="pedido-rodape">+ {feitos} concluídos</span>}
    </span>
  )
}

/** O detalhe do cartão de pedido: todos os passos e o que o agente usou (memórias e skills). */
export function PedidoDetalhe({ checklist, usou }: { checklist: readonly BoardChecklistItem[]; usou: BoardUso | null | undefined }): JSX.Element {
  const memorias = usou?.memorias.length ?? 0
  const partes = [memorias > 0 ? `${memorias} ${memorias === 1 ? 'memória' : 'memórias'}` : '', ...(usou?.skills ?? [])].filter(Boolean)
  return (
    <div className="pedido-detalhe">
      <ul className="pedido-lista" aria-label="Passos do pedido">
        {checklist.map((i) => (
          <li key={i.id} className={`pedido-passo ${i.status}`}>
            <span className={`pedido-caixa ${i.status}`} aria-hidden="true">{i.status === 'completed' ? '✓' : ''}</span>
            {i.texto}
          </li>
        ))}
      </ul>
      {partes.length > 0 && (
        <details className="pedido-usou">
          <summary>Usou: {partes.join(' · ')}</summary>
          {memorias > 0 && <ul>{usou!.memorias.map((m) => <li key={m}>{m}</li>)}</ul>}
        </details>
      )}
    </div>
  )
}

/** O que o cartão diz que falta, escrito (antes ficava só no tooltip da etiqueta "Aguardando você"):
 *  a ação do usuário ("Você precisa: …") ou, a fazer, o motivo do PO ("Falta: …"). */
export function acaoDoCartao(
  item: Pick<BoardItem, 'poUserAction' | 'poReason'>,
  status: BoardItemStatus
): { tipo: 'voce' | 'falta'; texto: string } | null {
  if (item.poUserAction?.trim()) return { tipo: 'voce', texto: item.poUserAction.trim() }
  if (status !== 'pending' || !item.poReason) return null
  const fimDeTurno = parseBoardTurnEndReason(item.poReason)
  const texto = fimDeTurno ? fimDeTurno.justification : item.poReason
  return texto?.trim() ? { tipo: 'falta', texto: texto.trim() } : null
}
