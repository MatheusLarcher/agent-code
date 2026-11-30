// A ordem que o WSJF (shared/boardPrioridade.ts) dá aos cartões abertos reais — para o Erick julgar
// antes de ir para a tela. Só leitura, numa cópia do banco. Uso: npx tsx scripts/po/medir-wsjf.ts [teste]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'
import { prioridadeWsjf } from '../../src/shared/boardPrioridade'
import type { BoardItem } from '../../src/shared/ipc'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55462, async (q: (sql: string) => unknown[]) => {
  const cards = q(`SELECT id, origin, conversation_id "conversationId", parent_id "parentId", po_title "poTitle", source_title "sourceTitle", source_status "sourceStatus",
      po_status "poStatus", po_reason "poReason", po_note "poNote", po_user_action "poUserAction", dismissed_at "dismissedAt", updated_at "updatedAt"
    FROM board_items WHERE dismissed_at IS NULL`) as BoardItem[]
  const filhos = new Map<string, number>()
  for (const c of cards) if (c.parentId) filhos.set(c.parentId, (filhos.get(c.parentId) ?? 0) + 1)
  const agora = Date.now()
  const lista = cards
    .map((c) => ({ c, p: prioridadeWsjf(c, { agora, filhos: filhos.get(c.id) ?? 0 }) }))
    .filter((x) => x.p)
    .sort((a, b) => b.p!.nota - a.p!.nota)
  lista.forEach(({ c, p }, i) =>
    console.log(`${String(i + 1).padStart(2)}. ${p!.nota.toFixed(1).padStart(4)}  ${(c.poTitle ?? c.sourceTitle ?? '').slice(0, 55).padEnd(55)}  (${p!.porque})`)
  )
})
