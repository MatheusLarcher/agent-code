/**
 * A escrita do cartão de pedido no SQLite (fora de sqliteRepository.ts pelo teto
 * de tamanho). Roda dentro do `write()` do repositório; o evento vai pelo `log`.
 */
import type { DatabaseSync } from 'node:sqlite'
import type { BoardItem, BoardItemEvent, BoardItemStatus, BoardUso } from '../../shared/ipc'
import { BOARD_COLUMNS, boardItemFromRow, boardSelectColumns, type BoardItemRow } from '../board/boardModel'
import { novoPedidoIds, statusDoChecklist, unirUso, type BoardPedidoInput } from '../board/boardPedido'

type LogEvent = (input: {
  boardItemId: string
  at: string
  kind: BoardItemEvent['kind']
  actor: BoardItemEvent['actor']
  fromStatus?: BoardItemStatus | null
  toStatus?: BoardItemStatus | null
  note?: string | null
}) => void

const SELECT = boardSelectColumns()
const ler = (db: DatabaseSync, id: string): BoardItem | null => {
  const row = db.prepare(`SELECT ${SELECT} FROM board_items WHERE id = ?`).get(id) as unknown as BoardItemRow | undefined
  return row ? boardItemFromRow(row) : null
}

export function upsertPedidoSqlite(db: DatabaseSync, input: BoardPedidoInput, log: LogEvent): BoardItem {
  const now = new Date().toISOString()
  const status = statusDoChecklist(input.checklist)
  const checklist = JSON.stringify(input.checklist)
  if (input.cardId) {
    const atual = ler(db, input.cardId)
    if (!atual) throw new TypeError(`Cartão inexistente: ${input.cardId}`)
    // Status do agente mudou: ele volta a mandar e a camada do PO solta (como em syncBoardItems).
    const solta = atual.sourceStatus !== status
    db.prepare(
      `UPDATE board_items SET checklist = ?, source_status = ?, revision = revision + 1, updated_at = ?
       ${solta ? ', po_status = NULL, po_reason = NULL, po_user_action = NULL, po_reply_kind = NULL' : ''} WHERE id = ?`
    ).run(checklist, status, now, input.cardId)
    if (atual.sourceStatus !== status) {
      log({ boardItemId: input.cardId, at: now, kind: 'status_changed', actor: 'agent', fromStatus: atual.sourceStatus, toStatus: status })
    }
    return ler(db, input.cardId)!
  }
  const { id, sourceId } = novoPedidoIds()
  const seq =
    Number(
      (db.prepare('SELECT COALESCE(MAX(seq), -1) + 1 AS next FROM board_items WHERE conversation_id = ?').get(input.conversationId) as {
        next?: number
      })?.next ?? 0
    ) || 0
  db.prepare(
    `INSERT INTO board_items(${BOARD_COLUMNS.trimEnd()}, checklist)
     VALUES(?, ?, ?, ?, 'agent', ?, ?, ?, NULL, ?, NULL, NULL, NULL, NULL, NULL, NULL, 1, ?, ?, ?)`
  ).run(id, input.projectId, input.projectCwd, input.conversationId, sourceId, input.titulo, status, seq, now, now, checklist)
  log({ boardItemId: id, at: now, kind: 'created', actor: 'agent', toStatus: status })
  return ler(db, id)!
}

export function addUsoSqlite(db: DatabaseSync, id: string, uso: BoardUso): BoardItem {
  const atual = ler(db, id)
  if (!atual) throw new TypeError(`Cartão inexistente: ${id}`)
  const now = new Date().toISOString()
  db.prepare('UPDATE board_items SET usou = ?, revision = revision + 1, updated_at = ? WHERE id = ?').run(
    JSON.stringify(unirUso(atual.usou, uso)),
    now,
    id
  )
  return ler(db, id)!
}
