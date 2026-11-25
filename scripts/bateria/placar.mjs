// Placar de uma ou mais rodadas da bateria (lado a lado para comparar antes × depois).
//   node scripts/bateria/placar.mjs <rodada> [<rodada> ...]     (sem argumento: a mais recente)
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

const DIR = path.join(import.meta.dirname, '..', '..', 'docs', 'bateria', 'resultados')
const rodadas = process.argv.slice(2)
if (!rodadas.length && existsSync(DIR)) rodadas.push(readdirSync(DIR).sort().at(-1))
if (!rodadas[0]) throw new Error('nenhuma rodada em docs/bateria/resultados')

// Resposta (app): soma do `result` de cada turno no turn-timing (o relógio do executor olha a cada 3 s).
const s = (ms) => (typeof ms === 'number' ? `${(ms / 1000).toFixed(1)} s` : '—')
const k = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))

for (const rodada of rodadas) {
  const pasta = path.join(DIR, rodada)
  const rs = readdirSync(pasta).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(path.join(pasta, f), 'utf8')))
  console.log(`\n## ${rodada}${rs[0]?.modelo ? ` — ${rs[0].modelo} ${rs[0].esforco}` : ''}\n`)
  console.log('| Tarefa | Status | Nota | Resposta (app) | Até o CLI receber | 1º texto | Chamadas | Contexto (cache) | Saída | Ferramentas | Perguntas | Falhou em |')
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|')
  let soma = 0, n = 0
  for (const r of rs) {
    if (r.status === 'erro') { console.log(`| ${r.tarefa} | erro | — | | | | | | | | | ${r.erro.slice(0, 60)} |`); continue }
    const t = r.tempos?.[0] ?? {}
    const c = r.contagem
    const falhas = r.itens.filter((i) => i.ok === false).map((i) => i.nome).join('; ') || '—'
    if (r.nota !== null) { soma += r.nota; n++ }
    console.log(`| ${r.tarefa} | ${r.status} | ${r.nota === null ? '—' : Math.round(r.nota * 100) + '%'} | ${s((r.tempos ?? []).reduce((soma, x) => soma + (x.result ?? 0), 0) || r.msTrabalho)} | ${s(t.enqueued)} | ${s(t.firstDelta)} | ${c.chamadas} | ${k(c.tokens.cacheLido + c.tokens.cacheCriado + c.tokens.entrada)} | ${k(c.tokens.saida)} | ${c.ferramentas} | ${c.perguntas} | ${falhas} |`)
  }
  if (n) console.log(`\n**Nota média:** ${Math.round((soma / n) * 100)}% em ${n} tarefa(s).`)
}
