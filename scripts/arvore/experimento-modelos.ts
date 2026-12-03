// Experimento 3 (D57, 0 tokens): modelo de sentido local mais forte? Mesmo acervo e gabarito, troca
// só o modelo (transformers.js, roda no PC) e mede a certa nas 8/20 primeiras — sentido sozinho e
// sentido + palavras (RRF) — mais RAM do processo e tempo (carga do modelo + busca por pedido).
// Modelos e5 pedem prefixo: "query: " no pedido e "passage: " nas memórias.
//
//   npx esbuild scripts/arvore/experimento-modelos.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.modelos.tmp.mjs
//   node scripts/arvore/.modelos.tmp.mjs --nome <nome> --pasta <memorias> --casos <casos.json> --modelo <id> --cache-vetores <pasta por modelo> [--e5]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { lerCasos } from '../medicoes/avaliar-escolha-memorias-metricas'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { embedderFor } from '../../src/main/memoryRanker'

const arg = (k: string, def?: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  const v = i >= 0 ? process.argv[i + 1] : def
  if (v === undefined) throw new Error(`falta --${k}`)
  return v
}
const nome = arg('nome')
const pasta = resolve(arg('pasta'))
const modelo = arg('modelo')
const e5 = process.argv.includes('--e5')
const casos = lerCasos(JSON.parse(readFileSync(resolve(arg('casos')), 'utf8').replace(/^﻿/, ''))).filter((c) => c.esperadas.length)

const base = embedderFor({ model: modelo })
let modo: 'passage' | 'query' = 'passage'
const embed = (textos: string[]): Promise<number[][]> => base(e5 ? textos.map((t) => `${modo}: ${t}`) : textos)

const mb = (): number => Math.round(process.memoryUsage().rss / 1048576)
const ram0 = mb()
const t0 = performance.now()
const prep = await prepararBusca(pasta, { cacheDir: resolve(arg('cache-vetores')), embed })
const carga = performance.now() - t0
modo = 'query'
const { ctx } = prep
const fichas = ctx.fichas.filter((f) => !f.sempre)

const posicoes = (pares: Array<[string, number]>): Map<string, number> =>
  new Map([...pares].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id], i) => [id, i + 1]))
const res = { s8: 0, s20: 0, r8: 0, r20: 0 }
let unidades = 0
let tBusca = 0
for (const c of casos) {
  const texto = c.conversa ? `${c.pedido}\n${c.conversa.slice(-600)}` : c.pedido
  const t1 = performance.now()
  const q = await ctx.sentido.consulta(texto)
  const rSem = posicoes(fichas.map((f) => [f.id, ctx.sentido.relevancia(q, f.id)]))
  const rLex = new Map(ctx.catalogo.buscarMemorias(texto).map((l, i) => [l.id, i + 1]))
  const rRrf = posicoes(fichas.map((f) => [f.id, 1 / (10 + rSem.get(f.id)!) + (rLex.has(f.id) ? 1 / (10 + rLex.get(f.id)!) : 0)]))
  tBusca += performance.now() - t1
  for (const g of c.esperadas.map((e) => (typeof e === 'string' ? [e] : e.umaDe))) {
    unidades++
    const s = Math.min(...g.map((id) => rSem.get(id) ?? Infinity))
    const r = Math.min(...g.map((id) => rRrf.get(id) ?? Infinity))
    if (s <= 8) res.s8++
    if (s <= 20) res.s20++
    if (r <= 8) res.r8++
    if (r <= 20) res.r20++
  }
}
const pct = (x: number): string => `${((x / Math.max(1, unidades)) * 100).toFixed(1)}%`
console.log(
  `| ${nome} | ${modelo}${e5 ? ' (e5)' : ''} | ${pct(res.s8)} | ${pct(res.s20)} | ${pct(res.r8)} | ${pct(res.r20)} | +${mb() - ram0} MB | ${(carga / 1000).toFixed(1)} s | ${(tBusca / casos.length).toFixed(0)} ms |`
)
