/**
 * Qual cartão de pedido a lista de passos do agente continua — regra pura, sem
 * modelo. Um passo com o mesmo id E o mesmo texto do checklist de um cartão
 * aberto = a mesma lista (o agente marcou, acrescentou ou tirou passos); nenhum =
 * pedido novo. O texto entra porque o agente às vezes recomeça a numeração.
 */
import { boardItemStatus, type BoardChecklistItem, type BoardItem, type TaskItem } from '../../shared/ipc'
import type { BoardPoWrite, PersistenceRepository } from '../persistence/types'

export const PEDIDO_TITULO_MAX = 80

export function ehPedido(card: BoardItem): boolean {
  return card.sourceId?.startsWith('pedido:') ?? false
}

export function checklistDe(items: readonly TaskItem[]): BoardChecklistItem[] {
  return items.map((i) => ({ id: i.id, texto: i.content, status: i.status }))
}

export function cartaoQueContinua(abertos: readonly BoardItem[], items: readonly TaskItem[]): BoardItem | null {
  const passos = new Set(items.map((i) => `${i.id}\u0000${i.content}`))
  const candidatos = abertos.filter(
    (c) =>
      ehPedido(c) &&
      !c.dismissedAt &&
      c.poStatus !== 'completed' &&
      (c.checklist ?? []).some((i) => passos.has(`${i.id}\u0000${i.texto}`))
  )
  return candidatos.reduce<BoardItem | null>((melhor, c) => (!melhor || c.seq > melhor.seq ? c : melhor), null)
}

export function tituloProvisorio(texto: string): string {
  const linha = (texto.split('\n').find((l) => l.trim()) ?? '').trim()
  return linha.length > PEDIDO_TITULO_MAX ? `${linha.slice(0, PEDIDO_TITULO_MAX - 1)}…` : linha
}

export const PEDIDO_NOVO_REASON = 'o agente começou outro pedido'

export interface GravarPedidoArgs {
  repository: Pick<PersistenceRepository, 'listBoardItems'> & Required<Pick<PersistenceRepository, 'upsertBoardPedido'>>
  projectId: string
  projectCwd: string
  conversationId: string
  items: readonly TaskItem[]
  /** A mensagem do usuário que abriu o turno (título provisório). */
  mensagem: string | null
  /** A escrita do PO usada para deixar o pedido anterior "a fazer". */
  writePo(input: BoardPoWrite): Promise<unknown>
}

/** Grava o snapshot como checklist do cartão de pedido; devolve o cartão (ou `null` sem passos). */
export async function gravarPedido(a: GravarPedidoArgs): Promise<BoardItem | null> {
  if (a.items.length === 0) return null
  const cards = await a.repository.listBoardItems({ projectIds: [a.projectId], conversationId: a.conversationId })
  const continua = cartaoQueContinua(cards, a.items)
  if (!continua) {
    for (const c of cards) {
      if (!ehPedido(c) || c.dismissedAt || boardItemStatus(c) === 'completed') continue
      await a.writePo({ id: c.id, poStatus: 'pending', poReason: PEDIDO_NOVO_REASON, actor: 'system' }).catch(() => undefined)
    }
  }
  const titulo = continua?.sourceTitle ?? (tituloProvisorio(a.mensagem ?? '') || tituloProvisorio(a.items[0].content))
  return a.repository.upsertBoardPedido({
    projectId: a.projectId,
    projectCwd: a.projectCwd,
    conversationId: a.conversationId,
    cardId: continua?.id ?? null,
    titulo,
    checklist: checklistDe(a.items)
  })
}

/** O que um evento de ferramenta diz do uso: memória lida (caminho dentro da pasta de memórias) ou skill aberta. */
export function usoDoEvento(nome: string, input: unknown, memoriesDir: string | null): { memoria?: string; skill?: string } {
  const i = (input ?? {}) as Record<string, unknown>
  if (nome === 'Skill' && typeof i.skill === 'string' && i.skill) return { skill: i.skill.split(':').pop()! }
  if (nome !== 'Read' || !memoriesDir || typeof i.file_path !== 'string') return {}
  const dir = memoriesDir.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const arq = i.file_path.replace(/\\/g, '/')
  return arq.toLowerCase().startsWith(`${dir}/`) ? { memoria: arq.slice(dir.length + 1) } : {}
}
