// Só leitura: quantos cartões ganham o selo "parado" e quais conversas passam do limite em "Fazendo",
// com os limites padrão (2 dias em Fazendo, 5 em A fazer, 3 em Fazendo por conversa). Cópia do banco.
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55460, async (q) => {
  const base = `FROM board_items WHERE dismissed_at IS NULL AND NOT (po_user_action IS NOT NULL OR coalesce(po_reason,'') LIKE 'aguardando autoriza%')`
  const st = `coalesce(po_status, source_status)`
  const r = q(`SELECT
      count(*) FILTER (WHERE ${st} = 'in_progress' AND updated_at < now() - interval '2 days') fazendo,
      count(*) FILTER (WHERE ${st} = 'pending' AND updated_at < now() - interval '5 days') afazer ${base}`)[0]
  console.log(`selo "parado": ${r.fazendo} em Fazendo (2+ dias), ${r.afazer} em A fazer (5+ dias)`)
  for (const w of q(`SELECT conversation_id, count(*) n ${base} AND ${st} = 'in_progress' GROUP BY 1 HAVING count(*) > 3 ORDER BY 2 DESC`))
    console.log(`  conversa ${w.conversation_id}: ${w.n} em Fazendo (limite 3)`)
})
