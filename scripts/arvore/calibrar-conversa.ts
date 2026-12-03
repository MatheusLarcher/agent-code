// Corte com o ASSUNTO DA CONVERSA (D61): além do pedido, o histórico da sessão (exportar-candidatas
// --pedidos) vira uma segunda consulta. Calibra pesos e corte e valida por SESSÃO (as sessões de
// teste nunca são vistas no ajuste). Nota = F1 do conjunto enviado (pontuar, sem juiz). 0 tokens.
//
//   npx esbuild scripts/arvore/calibrar-conversa.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.conversa.tmp.mjs
//   node scripts/arvore/.conversa.tmp.mjs --dados <cand.json> [--grupos 3]
import { readFileSync } from 'node:fs'
import { pontuar, semConceitosSempre, type Esperado } from '../medicoes/avaliar-escolha-memorias-metricas'

interface Cand { id: string; cos: number; rSem: number; rLex: number | null; cosConv: number | null; rLexConv: number | null; rConv?: number }
interface CasoC { id: string; sessao: string | null; esperadas: Esperado[]; aceitaveis: string[]; candidatas: Cand[] }
interface Regra { w: number; c: number; wv: number; piso: number; gap: number; n: number; gateConv: boolean }

const arg = (k: string, d?: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] : d! }
const d = JSON.parse(readFileSync(arg('dados'), 'utf8'))
const sempre = new Set<string>(d.sempre)
const casos: CasoC[] = d.casos.map((c: CasoC) => {
  const ord = [...c.candidatas].filter((x) => x.cosConv !== null).sort((a, b) => b.cosConv! - a.cosConv!)
  ord.forEach((x, i) => (x.rConv = i + 1))
  return { ...c, esperadas: semConceitosSempre(c.esperadas, sempre) }
})
const K = 10
const inv = (r: number | null | undefined): number => (r ? 1 / (K + r) : 0)
function escolher(c: CasoC, r: Regra): string[] {
  const xs = c.candidatas
  if (!xs.length) return []
  const temConv = xs.some((x) => x.cosConv !== null)
  const cc = temConv ? r.c : 0
  const nota = (x: Cand): number => (1 - cc) * (r.w * inv(x.rSem) + (1 - r.w) * inv(x.rLex)) + cc * (r.wv * inv(x.rConv) + (1 - r.wv) * inv(x.rLexConv))
  const forca = (x: Cand): number => (r.gateConv && x.cosConv !== null ? Math.max(x.cos, x.cosConv) : x.cos)
  const topo = Math.max(...xs.map(forca))
  if (topo < r.piso) return []
  return [...xs].sort((a, b) => nota(b) - nota(a)).filter((x) => forca(x) >= r.piso && forca(x) >= topo - r.gap).slice(0, r.n).map((x) => x.id)
}
const media = (cs: CasoC[], r: Regra): number => cs.reduce((s, c) => s + pontuar(escolher(c, r), c.esperadas, c.aceitaveis).nota, 0) / Math.max(1, cs.length)

const GRADE: Regra[] = []
for (const w of [0, 0.5, 1]) for (const c of [0, 0.25, 0.5, 0.75, 1]) for (const wv of [0, 0.5, 1])
  for (const piso of [0, 0.85, 0.86, 0.865, 0.87, 0.875, 0.88, 0.885, 0.89]) for (const gap of [0.005, 0.01, 0.015, 0.02, 0.03, 1])
    for (const n of [1, 2, 3]) for (const gateConv of [false, true]) {
      if (c === 0 && (wv !== 0 || gateConv)) continue
      GRADE.push({ w, c, wv, piso, gap, n, gateConv })
    }
const melhor = (cs: CasoC[], filtro: (r: Regra) => boolean = () => true): Regra => {
  let b = GRADE[0], bn = -1
  for (const r of GRADE) if (filtro(r)) { const n = media(cs, r); if (n > bn) { bn = n; b = r } }
  return b
}
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`
const fmt = (r: Regra): string => `conversa ${r.c} (sentido ${r.wv}) · pedido: sentido ${r.w} · piso ${r.piso} · distância ${r.gap} · até ${r.n}${r.gateConv ? ' · força da conversa conta' : ''}`

console.log(`${casos.length} pedidos, ${new Set(casos.map((c) => c.sessao)).size} sessões, ${GRADE.length} regras`)
console.log(`nunca manda nada: ${pct(media(casos, { w: 0, c: 0, wv: 0, piso: 9, gap: 0, n: 0, gateConv: false }))}`)
const semConv = melhor(casos, (r) => r.c === 0)
const comConv = melhor(casos)
console.log(`ajustada em tudo — só o pedido: ${pct(media(casos, semConv))} · com a conversa: ${pct(media(casos, comConv))}`)
console.log(`  regra com a conversa: ${fmt(comConv)}`)
// Validação por sessão: grupos de sessões; ajusta nos outros, mede no grupo.
const sessoes = [...new Set(casos.map((c) => c.sessao ?? c.id))].sort()
const G = Number(arg('grupos', '3'))
let sSem = 0, sCom = 0
for (let g = 0; g < G; g++) {
  const teste = new Set(sessoes.filter((_, i) => i % G === g))
  const tr = casos.filter((c) => !teste.has(c.sessao ?? c.id))
  const te = casos.filter((c) => teste.has(c.sessao ?? c.id))
  const rs = melhor(tr, (r) => r.c === 0), rc = melhor(tr)
  sSem += te.reduce((s, c) => s + pontuar(escolher(c, rs), c.esperadas, c.aceitaveis).nota, 0)
  sCom += te.reduce((s, c) => s + pontuar(escolher(c, rc), c.esperadas, c.aceitaveis).nota, 0)
}
console.log(`validação por sessão (${G} grupos, sessões nunca vistas): só o pedido ${pct(sSem / casos.length)} · com a conversa ${pct(sCom / casos.length)}`)
