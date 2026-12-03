// Só leitura: as colunas das tabelas do quadro e das conversas (para montar a linha de base do PO).
// Uso: node scripts/po/esquema.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55440, async (q) => {
  const cols = q(`SELECT table_name, string_agg(column_name || ':' || data_type, ', ' ORDER BY ordinal_position) AS cols
    FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name IN ('board_items','board_item_events','conversations','context_turn','handoff_envios','handoff_entregas')
    GROUP BY table_name`)
  for (const t of cols) console.log(`\n${t.table_name}: ${t.cols}`)
  const n = q(`SELECT (SELECT count(*) FROM board_items) AS cartoes, (SELECT count(*) FROM board_item_events) AS eventos, (SELECT count(*) FROM conversations) AS conversas`)
  console.log('\ncontagens:', JSON.stringify(n[0]))
})
