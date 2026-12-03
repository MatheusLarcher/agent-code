// Só leitura: dispensas automáticas por hora (para ver se a correção da 0.1.203 parou a repetição).
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55442 + 1, async (q) => {
  for (const r of q(`SELECT to_char(at AT TIME ZONE 'America/Sao_Paulo','DD/MM HH24":00"') hora, count(*) n FROM board_item_events
      WHERE kind = 'dismissed' AND actor = 'system' GROUP BY 1 ORDER BY 1`)) console.log(`  ${r.hora}  ${r.n}`)
})
