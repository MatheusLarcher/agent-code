// Só leitura: o consumo de tokens e o custo estimado registrados pelo app (context_turn.usage_json),
// por dia e por conversa. Uso: node scripts/analise-conversas/consumo.mjs [teste|principal] [--formato]
import { INSTANCIAS, instancia, lerBanco } from './banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55461, async (q) => {
  if (process.argv.includes('--formato')) {
    console.log(JSON.stringify(q(`SELECT payload->'tokens' t FROM conversations WHERE payload ? 'tokens' ORDER BY updated_at DESC LIMIT 1`), null, 1).slice(0, 1500))
    return
  }
  const num = (k) => `coalesce((usage_json->>'${k}')::numeric, 0)`
  const porDia = q(`SELECT to_char(to_timestamp(started_at / 1000) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM') dia, count(*) turnos,
      sum(${num('inputTokens')}) entrada, sum(${num('outputTokens')}) saida, sum(${num('cacheReadTokens')}) cache_lido, sum(${num('cacheWriteTokens')}) cache_gravado, sum(${num('costUsd')}) custo
    FROM context_turn WHERE usage_json IS NOT NULL GROUP BY 1 ORDER BY min(started_at)`)
  console.log('dia    turnos   entrada    saída   cache lido  cache grav.   custo US$')
  for (const r of porDia) console.log(`${r.dia}  ${String(r.turnos).padStart(6)} ${String(Math.round(r.entrada)).padStart(9)} ${String(Math.round(r.saida)).padStart(8)} ${String(Math.round(r.cache_lido)).padStart(12)} ${String(Math.round(r.cache_gravado)).padStart(12)} ${Number(r.custo).toFixed(2).padStart(10)}`)
})
