// Só leitura: o consumo de tokens registrado pelo app (llm_usage_totals — cada chamada aos modelos,
// somada por dia, modelo e conversa) e a última leitura de uso de cada conta Claude.
// Uso: node scripts/analise-conversas/consumo.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from './banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
const mil = (n) => `${(Number(n) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
await lerBanco(INSTANCIAS[nome].pgdata, 55461, async (q) => {
  const tot = (where = 'true') => `SELECT sum(sum_input) entrada, sum(sum_output) saida, sum(sum_cache_read) cache_lido, sum(sum_cache_write) cache_grav, coalesce(sum(sum_cost),0) custo, sum(call_count) chamadas FROM llm_usage_totals WHERE ${where}`
  console.log('POR DIA')
  for (const r of q(`SELECT day, sum(call_count) chamadas, sum(sum_input + sum_cache_read + sum_cache_write) entrada_total, sum(sum_output) saida, coalesce(sum(sum_cost),0) custo FROM llm_usage_totals GROUP BY day ORDER BY day`))
    console.log(`  ${r.day}  ${String(r.chamadas).padStart(6)} chamadas · entrada ${mil(r.entrada_total).padStart(9)} · saída ${mil(r.saida).padStart(7)} · US$ ${Number(r.custo).toFixed(2)}`)
  console.log('POR MODELO (tudo)')
  for (const r of q(`SELECT model, sum(call_count) chamadas, sum(sum_input + sum_cache_read + sum_cache_write) entrada_total, sum(sum_output) saida, coalesce(sum(sum_cost),0) custo FROM llm_usage_totals GROUP BY model ORDER BY custo DESC`))
    console.log(`  ${r.model.padEnd(22)} ${String(r.chamadas).padStart(6)} chamadas · entrada ${mil(r.entrada_total).padStart(9)} · saída ${mil(r.saida).padStart(7)} · US$ ${Number(r.custo).toFixed(2)}`)
  console.log('POR PAPEL (agente principal × subagentes/ajudantes)')
  for (const r of q(`SELECT coalesce(nullif(subagent_type,''),'(agente principal)') papel, sum(call_count) chamadas, coalesce(sum(sum_cost),0) custo FROM llm_usage_totals GROUP BY 1 ORDER BY custo DESC LIMIT 8`))
    console.log(`  ${r.papel.padEnd(24)} ${String(r.chamadas).padStart(6)} chamadas · US$ ${Number(r.custo).toFixed(2)}`)
  const t = q(tot())[0]
  console.log(`TOTAL: ${t.chamadas} chamadas · entrada ${mil(t.entrada)} + cache lido ${mil(t.cache_lido)} + cache gravado ${mil(t.cache_grav)} · saída ${mil(t.saida)} · US$ ${Number(t.custo).toFixed(2)} (estimado)`)
  const kv = q(`SELECT value_text AS value FROM device_kv WHERE key = 'agentcode.claude-accounts.v1' UNION ALL SELECT value_text AS value FROM global_kv WHERE key = 'agentcode.claude-accounts.v1' LIMIT 1`)[0]
  if (kv) {
    const lista = typeof kv.value === 'string' ? JSON.parse(kv.value) : kv.value
    for (const a of lista.accounts ?? []) {
      const w = a.usage?.windows ?? {}
      const pct = (k) => (w[k]?.utilization == null ? '—' : `${Math.round(w[k].utilization)}%`)
      const quando = a.usage?.at ? new Date(a.usage.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
      console.log(`CONTA ${a.email ?? a.id}: 5 h ${pct('five_hour')} · semana ${pct('seven_day')} (leitura de ${quando})`)
    }
  }
})
