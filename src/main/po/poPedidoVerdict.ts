/**
 * O veredito do PO por pedido (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md):
 *
 *   PEDIDO <id>|NOVO | <título> | <resumo> | CONCLUIDO
 *   PEDIDO <id>|NOVO | <título> | <resumo> | FALTA: <o que falta>
 *
 * Mais o que ficou do PO antigo: AUTORIZAR/REVOGAR, SEGURAR e ETAPA (esta pelo
 * `applyPoVerdict` de sempre, só com as linhas ETAPA). NOVA, FEITA, ANDAMENTO,
 * TITULO e PENDENTE não valem mais: são ignorados.
 */
import type { BoardItem } from '../../shared/ipc'
import { applyPoVerdict, type PoApplyDeps, type PoApplyProgress, type PoApplyTarget } from './poApply'
import { parsePoAuthorization } from './poAuthorization'
import { parsePoHold } from './poHold'
import { clamp } from './poPrompt'
import { BOARD_USER_ACTION_MAX_CHARS } from '../board/boardUserAction'

export const PO_PEDIDO_ENTREGUE_REASON = 'entregue'

export interface PoPedidoOp {
  id: string | null
  titulo: string
  resumo: string
  concluido: boolean
  falta: string | null
  /** O que o USUÁRIO precisa fazer (só com FALTA): vira o "Aguardando você" com a recomendação. */
  voce?: string
}

const LINHA = /^PEDIDO\s+(\S+)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*(CONCLU[IÍ]DO|FALTA:\s*([^|]+?))\s*(?:\|\s*VOC[ÊE]:\s*(.+?))?\s*$/i

export function parsePoPedido(text: string): PoPedidoOp[] {
  const ops: PoPedidoOp[] = []
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const m = LINHA.exec(raw.trim())
    if (!m) continue
    const falta = m[5]?.trim() || null
    const voce = falta ? m[6]?.trim() || null : null
    ops.push({ id: /^novo$/i.test(m[1]) ? null : m[1], titulo: m[2].trim(), resumo: m[3].trim(), concluido: !falta, falta, ...(voce ? { voce } : {}) })
  }
  return ops
}

export type PoPedidoTarget = PoApplyTarget & {
  /** O `git status` do fim do turno tinha mudanças: o pedido concluído com autorização vira rotina de commit. */
  gitDirty?: boolean
}

export async function applyPoPedidoVerdict(
  deps: PoApplyDeps,
  target: PoPedidoTarget,
  text: string,
  cards: BoardItem[],
  progress: PoApplyProgress
): Promise<void> {
  const { convId, cwd, projectId } = target
  const daConversa = new Map(cards.filter((c) => c.conversationId === convId).map((c) => [c.id, c]))
  for (const op of parsePoPedido(text)) {
    const status = op.concluido ? 'completed' : 'pending'
    const reason = op.falta ?? PO_PEDIDO_ENTREGUE_REASON
    if (op.id === null) {
      const created = await deps.board.createPoItem({
        projectId, projectCwd: cwd, conversationId: convId, title: op.titulo, status, reason,
        ...(op.resumo ? { note: op.resumo } : {}),
        ...(op.voce ? { userAction: clamp(op.voce, BOARD_USER_ACTION_MAX_CHARS) } : {})
      })
      if (created) progress.touched.push(created.id)
    } else if (daConversa.has(op.id)) {
      await deps.board.applyPo({
        id: op.id, poTitle: op.titulo, poNote: op.resumo || null, poStatus: status, poReason: reason,
        userAction: op.voce ? clamp(op.voce, BOARD_USER_ACTION_MAX_CHARS) : null
      })
      progress.touched.push(op.id)
    } else if (op.concluido && target.foreign?.has(op.id)) {
      // O "a fazer" de outra conversa (poForeign.ts): o turno daqui pode concluí-lo, e só isso —
      // não renomeia nem reprova, e a rotina de commit é da conversa que fez o pedido.
      await deps.board.applyPo({ id: op.id, poStatus: 'completed', poReason: reason })
      progress.touched.push(op.id)
      progress.applied++
      continue
    } else {
      continue
    }
    progress.applied++
    if (op.concluido && target.authorization && target.gitDirty) {
      await deps.queueRoutine?.(convId, { title: op.titulo, push: target.authorization.push, cwd, projectId })
    }
  }

  const authOp = parsePoAuthorization(text)
  if (authOp && deps.authorize) {
    await deps.authorize(convId, authOp)
    progress.applied++
  }
  const hold = target.next ? parsePoHold(text) : null
  if (hold && target.next && deps.holdNext) {
    await deps.holdNext(target.next.envioId, hold)
    progress.applied++
  }
  // ETAPA: o caminho de sempre, só com as linhas ETAPA (o placar do Planejador).
  const etapas = (text ?? '').split(/\r?\n/).filter((l) => /^\s*ETAPA\b/i.test(l)).join('\n')
  if (etapas && target.envioEtapas?.length) {
    await applyPoVerdict(deps, { ...target, returned: [], next: null, authorization: null }, etapas, cards, progress)
  }
}
