// Linha de base do PO (plano aprovado em 30/11, fase 1): o que o quadro tem hoje frente aos pedidos de
// verdade de cada conversa. Só leitura, numa cópia do banco; não imprime texto de mensagem.
// Uso: node scripts/po/linha-de-base.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55452, async (q) => {
  // Status efetivo = o do PO quando ele deu um; senão, o do agente (boardItemStatus).
  const cartoes = `SELECT b.*, coalesce(b.po_status, b.source_status) AS st FROM board_items b`
  const porConversa = q(`
    WITH pedidos AS (
      SELECT c.conversation_id, count(*) FILTER (WHERE coalesce((m->>'injected')::boolean, false) = false AND coalesce((m->>'canceled')::boolean, false) = false) AS pedidos
      FROM conversations c, jsonb_array_elements(c.payload->'messages') m WHERE m->>'kind' = 'user' AND c.deleted_at IS NULL GROUP BY 1),
    q AS (${cartoes})
    SELECT p.conversation_id AS conv, p.pedidos,
      count(q.id) AS cartoes,
      count(q.id) FILTER (WHERE q.origin = 'po') AS do_po,
      count(q.id) FILTER (WHERE q.dismissed_at IS NULL AND q.st IN ('pending','in_progress')) AS abertos,
      count(q.id) FILTER (WHERE q.dismissed_at IS NULL AND q.st = 'in_progress' AND q.updated_at < now() - interval '1 day') AS fazendo_parado_1d,
      count(q.id) FILTER (WHERE q.dismissed_at IS NULL AND q.st = 'pending' AND (q.po_user_action IS NOT NULL OR q.po_reason LIKE 'aguardando autoriza%')) AS esperam_voce,
      count(q.id) FILTER (WHERE q.dismissed_at IS NULL AND q.st = 'completed') AS concluidos_visiveis
    FROM pedidos p LEFT JOIN q ON q.conversation_id = p.conversation_id
    GROUP BY 1, 2 ORDER BY p.pedidos DESC`)
  console.log('\nPor conversa (pedidos = mensagens suas, sem as automáticas/canceladas):')
  console.log('  conversa            pedidos cartões do_PO abertos fazendo_parado>1d esperam_você concluídos_à_vista')
  for (const r of porConversa) console.log(`  ${r.conv.slice(0, 18).padEnd(18)} ${String(r.pedidos).padStart(7)} ${String(r.cartoes).padStart(7)} ${String(r.do_po).padStart(6)} ${String(r.abertos).padStart(7)} ${String(r.fazendo_parado_1d).padStart(17)} ${String(r.esperam_voce).padStart(12)} ${String(r.concluidos_visiveis).padStart(18)}`)

  // Vai-e-volta: cartão que muda de coluna sem o trabalho andar ("o usuário retomou" / "terminou sem concluir").
  const vaiEVolta = q(`
    SELECT b.id, count(*) FILTER (WHERE e.kind = 'status_changed') AS trocas,
      count(*) FILTER (WHERE e.note LIKE 'o usu_rio retomou%') AS retomou,
      count(*) FILTER (WHERE e.note LIKE 'o turno terminou sem concluir%') AS sem_concluir
    FROM board_items b JOIN board_item_events e ON e.board_item_id = b.id GROUP BY b.id HAVING count(*) FILTER (WHERE e.kind = 'status_changed') >= 4 ORDER BY trocas DESC`)
  console.log(`\nCartões com 4+ trocas de coluna: ${vaiEVolta.length} (máximo ${vaiEVolta[0]?.trocas ?? 0} trocas; "o usuário retomou": ${vaiEVolta.reduce((s, r) => s + Number(r.retomou), 0)}, "terminou sem concluir": ${vaiEVolta.reduce((s, r) => s + Number(r.sem_concluir), 0)})`)

  const totais = q(`WITH q AS (${cartoes}) SELECT count(*) total, count(*) FILTER (WHERE dismissed_at IS NULL) visiveis,
      count(*) FILTER (WHERE dismissed_at IS NULL AND st IN ('pending','in_progress')) abertos,
      count(*) FILTER (WHERE dismissed_at IS NULL AND st IN ('pending','in_progress') AND updated_at < now() - interval '3 days') abertos_3d,
      count(*) FILTER (WHERE parent_id IS NOT NULL) filhos FROM q`)[0]
  console.log(`\nQuadro: ${totais.total} cartões (${totais.visiveis} à vista); abertos ${totais.abertos}, dos quais ${totais.abertos_3d} sem mexer há 3+ dias; ${totais.filhos} cartões-filho (etapas).`)
})
