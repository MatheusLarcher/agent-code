/**
 * Regras puras do cartão de pedido (um cartão por pedido do usuário, com a lista
 * de passos do agente como checklist) — as mesmas para SQLite e PostgreSQL.
 */
import { randomUUID } from 'node:crypto'
import type { BoardChecklistItem, BoardItemStatus, BoardUso } from '../../shared/ipc'

export interface BoardPedidoInput {
  projectId: string
  projectCwd: string
  conversationId: string
  /** `null` cria um cartão novo; um id atualiza o checklist dele. */
  cardId: string | null
  titulo: string
  checklist: BoardChecklistItem[]
}

/** Todos os itens concluídos (e ao menos um) → concluído; senão, em andamento. */
export function statusDoChecklist(checklist: readonly BoardChecklistItem[]): BoardItemStatus {
  return checklist.length > 0 && checklist.every((i) => i.status === 'completed') ? 'completed' : 'in_progress'
}

export function novoPedidoIds(): { id: string; sourceId: string } {
  const uuid = randomUUID()
  return { id: `bi-pedido-${uuid.slice(0, 12)}`, sourceId: `pedido:${uuid}` }
}

/** União sem repetição, na ordem em que apareceram. */
export function unirUso(atual: BoardUso | null | undefined, novo: BoardUso): BoardUso {
  const unir = (a: string[] = [], b: string[]): string[] => [...new Set([...a, ...b])]
  return { memorias: unir(atual?.memorias, novo.memorias), skills: unir(atual?.skills, novo.skills) }
}
