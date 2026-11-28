// Busca sem IA (palavras + sentido + assunto da conversa, D60/D61) separa as 6 candidatas; a IA
// (Haiku, pelo `claude -p` com o login do usuário — CUSTA TOKENS) decide quais mandar, ou nenhuma.
// Compara com o gabarito conferido (pontuar, sem juiz) e soma os tokens reais de cada chamada.
//
//   npx esbuild scripts/arvore/avaliar-ia-candidatas.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.ia-cand.tmp.mjs
//   node scripts/arvore/.ia-cand.tmp.mjs --dados <cand.json> --memorias <pasta> --conversas <conv.json> --saida <res.json>
//        [--modelo claude-haiku-5-5] [--max 106] [--paralelo 4] [--top 6] [--prompt v1|v2|v3]
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pontuar, semConceitosSempre } from '../medicoes/avaliar-escolha-memorias-metricas'

const arg = (k: string, d?: string): string => { const i = process.argv.indexOf(`--${k}`); const v = i >= 0 ? process.argv[i + 1] : d; if (v === undefined) throw new Error(`falta --${k}`); return v }
const dados = JSON.parse(readFileSync(arg('dados'), 'utf8'))
const memDir = arg('memorias')
const conversas: Record<string, string> = JSON.parse(readFileSync(arg('conversas'), 'utf8'))
const modelo = arg('modelo', 'claude-haiku-5-5')
const top = Number(arg('top', '6'))
const saidaArq = arg('saida')
const sempre = new Set<string>(dados.sempre)

type C = { id: string; cos: number; rSem: number; rLex: number | null; cosConv: number | null; rLexConv: number | null; rConv?: number }
const K = 10
const inv = (r: number | null | undefined): number => (r ? 1 / (K + r) : 0)
// Regra de ordem calibrada em 28/11 (calibrar-conversa): conversa 0,75; sentido e palavras meio a meio.
function ordenar(cs: C[]): C[] {
  const conv = [...cs].filter((x) => x.cosConv !== null).sort((a, b) => b.cosConv! - a.cosConv!)
  conv.forEach((x, i) => (x.rConv = i + 1))
  const cc = conv.length ? 0.75 : 0
  const nota = (x: C): number => (1 - cc) * (0.5 * inv(x.rSem) + 0.5 * inv(x.rLex)) + cc * (0.5 * inv(x.rConv) + 0.5 * inv(x.rLexConv))
  return [...cs].sort((a, b) => nota(b) - nota(a))
}
function ficha(id: string): string {
  const t = readFileSync(join(memDir, id), 'utf8')
  const desc = /^description:\s*"?(.+?)"?\s*$/m.exec(t)?.[1] ?? ''
  const tema = /^tema:\s*(.+)$/m.exec(t)?.[1] ?? ''
  const gat = [...(/^gatilhos:\n((?:[ \t]+- .+\n)+)/m.exec(t)?.[1] ?? '').matchAll(/- "?(.+?)"?\s*$/gm)].map((m) => m[1]).slice(0, 4).join(' / ')
  return `[${id}] tema ${tema || '-'} — ${desc}${gat ? ` (quando: ${gat})` : ''}`.slice(0, 420)
}
const PROMPTS: Record<string, string> = {
  v1: `Você decide quais memórias salvas devem acompanhar a próxima mensagem do usuário para o assistente responder bem.
Regras: escolha de 0 a 3 memórias da lista; escolha só o que muda ou ajuda a resposta; considere o ASSUNTO da conversa (o pedido pode ser curto e continuar um trabalho em andamento); se nenhuma ajudar, escolha nenhuma.
Responda SOMENTE com JSON: {"usar": ["<id>", ...]}`,
  // v2 (28/11): na v1 a IA mandava memória em 20 de 36 pedidos que não precisavam de nada.
  v2: `Você decide se alguma memória salva deve acompanhar a próxima mensagem do usuário.
O PADRÃO É NENHUMA: a maioria das mensagens (conversa, confirmação, pergunta geral, tarefa que a própria conversa já explica) não precisa de memória.
Escolha uma memória SÓ se, sem ela, o assistente responderia diferente ou pior — uma regra, decisão, número ou preferência que a conversa não traz.
O pedido pode ser curto e continuar um trabalho em andamento: use o ASSUNTO da conversa para julgar.
No máximo 2. Parecer do mesmo projeto NÃO basta.
Responda SOMENTE com JSON, sem explicação: {"usar": []} ou {"usar": ["<id>"]}`,
  // v3 (28/11): a v2 recusava demais (Sonnet: "nenhuma" até para a regra de como contar os votos
  // quando o pedido falava da candidata). Mantém o silêncio na conversa solta e manda incluir a
  // memória que GOVERNA o assunto do pedido.
  v3: `Você decide quais memórias salvas devem acompanhar a próxima mensagem do usuário.
NENHUMA quando a mensagem é conversa solta (ok, valeu, continua, bom dia), pergunta geral, ou de um assunto que nenhuma memória cobre.
INCLUA a memória quando a mensagem (ou o trabalho em andamento na conversa) é sobre o assunto dela E ela traz uma regra, definição, número, decisão ou preferência desse assunto — mesmo que o assistente conseguisse responder sem ela. Ex.: o pedido mexe nos dados de um projeto e há uma memória dizendo como esses dados devem ser contados.
O pedido pode ser curto e continuar um trabalho em andamento: use o ASSUNTO da conversa para julgar.
Entre memórias parecidas, prefira a mais específica para o pedido. No máximo 3.
Responda SOMENTE com JSON, sem explicação: {"usar": []} ou {"usar": ["<id>", ...]}`
}
const PROMPT = PROMPTS[arg('prompt', 'v2')]

function perguntar(prompt: string): Promise<{ texto: string | null; uso: Record<string, number>; custo: number }> {
  return new Promise((res) => {
    const p = spawn('claude', ['-p', '--model', modelo, '--output-format', 'json', '--system-prompt', 'Responda só com o JSON pedido.', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'])
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.on('close', () => {
      try {
        const j = JSON.parse(out)
        res({ texto: typeof j.result === 'string' && !j.is_error ? j.result : null, uso: j.usage ?? {}, custo: j.total_cost_usd ?? 0 })
      } catch { res({ texto: null, uso: {}, custo: 0 }) }
    })
    p.stdin.end(prompt)
  })
}

const casos = dados.casos.slice(0, Number(arg('max', '9999')))
const anteriores: Record<string, unknown> = existsSync(saidaArq) ? JSON.parse(readFileSync(saidaArq, 'utf8')).porCaso ?? {} : {}
const porCaso: Record<string, any> = { ...anteriores }
let i = 0
async function trabalhador(): Promise<void> {
  while (i < casos.length) {
    const c = casos[i++]
    if (porCaso[c.id]?.texto) continue // retomada: não paga de novo
    const cands = ordenar(c.candidatas).slice(0, top)
    const conv = (conversas[c.id] ?? '').slice(-1500)
    const prompt = `${PROMPT}\n\n# CONVERSA ANTES (mais recente por último)\n${conv || '(início da conversa)'}\n\n# MENSAGEM AGORA\n${c.pedido}\n\n# MEMÓRIAS CANDIDATAS\n${cands.map((x) => ficha(x.id)).join('\n')}`
    const r = await perguntar(prompt)
    const ids = new Set(cands.map((x) => x.id))
    let escolhidas: string[] = []
    try { escolhidas = (JSON.parse(/\{[\s\S]*\}/.exec(r.texto ?? '')?.[0] ?? '{}').usar ?? []).filter((x: string) => ids.has(x)).slice(0, 3) } catch {}
    porCaso[c.id] = { texto: r.texto, escolhidas, uso: r.uso, custo: r.custo, candidatas: [...ids] }
    writeFileSync(saidaArq, JSON.stringify({ modelo, porCaso }, null, 1))
    process.stdout.write(r.texto ? '.' : 'x')
  }
}
await Promise.all(Array.from({ length: Number(arg('paralelo', '4')) }, trabalhador))

let soma = 0, n = 0, falhas = 0, nada = 0, certaNasCands = 0, unid = 0
const tok = { entrada: 0, saida: 0, cacheLido: 0, cacheCriado: 0, custo: 0 }
for (const c of casos) {
  const r = porCaso[c.id]
  if (!r) continue
  if (!r.texto) falhas++
  const esp = semConceitosSempre(c.esperadas, sempre)
  soma += pontuar(r.escolhidas, esp, c.aceitaveis).nota
  n++
  if (!r.escolhidas.length) nada++
  for (const e of esp) { unid++; if ((typeof e === 'string' ? [e] : e.umaDe).some((x: string) => r.candidatas.includes(x))) certaNasCands++ }
  tok.entrada += r.uso.input_tokens ?? 0
  tok.saida += r.uso.output_tokens ?? 0
  tok.cacheLido += r.uso.cache_read_input_tokens ?? 0
  tok.cacheCriado += r.uso.cache_creation_input_tokens ?? 0
  tok.custo += r.custo ?? 0
}
const total = tok.entrada + tok.saida + tok.cacheLido + tok.cacheCriado
console.log(`\n${modelo}: ${n} pedidos · nota (conjunto certo) ${((100 * soma) / n).toFixed(1)}% · mandou nenhuma em ${nada} · falhas ${falhas}`)
console.log(`certa estava entre as ${top} candidatas: ${((100 * certaNasCands) / Math.max(1, unid)).toFixed(1)}% (${certaNasCands}/${unid})`)
console.log(`tokens: entrada ${tok.entrada} · saída ${tok.saida} · cache lido ${tok.cacheLido} · cache criado ${tok.cacheCriado} · total ${total} (${Math.round(total / Math.max(1, n))} por pedido) · custo informado US$ ${tok.custo.toFixed(3)}`)
