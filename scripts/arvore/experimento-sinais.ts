// Experimento 2 (D56, 0 tokens): qual combinação MATEMÁTICA traz a memória certa para as primeiras
// posições? Liga os sinais um a um sobre o acervo todo (busca achatada) e mede, por pedido com
// gabarito: a certa entre as 8 primeiras (R@8), entre as 20 (R@20) e a posição média da 1ª certa (MRR).
//   S1 sentido (texto + gatilhos) · S2 palavras · S3 RRF(sentido, palavras) · S4 + tema da conversa
//   · S5 + nível/data/importância · S6 + descrição (título + gancho, vetor próprio)
//
//   npx esbuild scripts/arvore/experimento-sinais.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.sinais.tmp.mjs
//   node scripts/arvore/.sinais.tmp.mjs --nome <nome> --pasta <memorias> --casos <casos.json> [--cache-vetores <pasta>] [--modelo Xenova/multilingual-e5-small]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { lerCasos } from '../medicoes/avaliar-escolha-memorias-metricas'
import { PASTAS_GENERICAS } from '../../src/main/memoria/orquestracao/bibliotecario'
import { escolherTema } from '../../src/main/memoria/orquestracao/busca'
import type { FichaMemoria, Nivel } from '../../src/main/memoria/orquestracao/fichas'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { pagerankPersonalizado } from '../../src/main/memoria/orquestracao/grafo'
import { embedderFor } from '../../src/main/memoryRanker'

const arg = (k: string, def?: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  const v = i >= 0 ? process.argv[i + 1] : def
  if (v === undefined) throw new Error(`falta --${k}`)
  return v
}
const nome = arg('nome')
const pasta = resolve(arg('pasta'))
const casos = lerCasos(JSON.parse(readFileSync(resolve(arg('casos')), 'utf8').replace(/^﻿/, ''))).filter((c) => c.esperadas.length)
const cacheDir = process.argv.includes('--cache-vetores') ? resolve(arg('cache-vetores')) : undefined

const modelo = process.argv.includes('--modelo') ? arg('modelo') : undefined
const embed = embedderFor({ model: modelo })
const prep = await prepararBusca(pasta, { cacheDir, modelo, bibliotecario: { pastasGenericas: PASTAS_GENERICAS } })
const { ctx } = prep
const fichas = ctx.fichas.filter((f) => !f.sempre)
const descr = await embed(fichas.map((f) => `${f.titulo}. ${f.gancho}`))
const vDescr = new Map(fichas.map((f, i) => [f.id, descr[i] ?? []]))

const K = 10
const PESO_NIVEL: Record<Nivel, number> = { fast: 1.1, curto: 1.05, medio: 1, longo: 0.95, observacao: 1 }
const recencia = (f: FichaMemoria): number => {
  const t = Math.max(f.ultimoUsoEm ?? -Infinity, f.modificadaEm ?? -Infinity, f.criadaEm ?? -Infinity)
  return Number.isFinite(t) ? 0.9 + 0.1 * Math.exp(-Math.max(0, ctx.hoje - t) / 86_400_000 / 120) : 0.9
}
const posicoes = (pares: Array<[string, number]>): Map<string, number> =>
  new Map([...pares].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id], i) => [id, i + 1]))

type Sinal = 'S1 sentido' | 'S2 palavras' | 'S3 sentido+palavras (RRF)' | 'S4 + tema' | 'S5 + nível/data/importância' | 'S6 + descrição' | 'S7 S3 + grafo (PageRank)'
const SINAIS: Sinal[] = ['S1 sentido', 'S2 palavras', 'S3 sentido+palavras (RRF)', 'S4 + tema', 'S5 + nível/data/importância', 'S6 + descrição', 'S7 S3 + grafo (PageRank)']
const soma: Record<Sinal, { r8: number; r20: number; mrr: number }> = Object.fromEntries(SINAIS.map((s) => [s, { r8: 0, r20: 0, mrr: 0 }])) as never
let unidades = 0

for (const c of casos) {
  const texto = c.conversa ? `${c.pedido}\n${c.conversa.slice(-600)}` : c.pedido
  const q = await ctx.sentido.consulta(texto)
  const tema = escolherTema(texto, q, ctx, { tema: null })
  const ligados = new Map(tema ? ctx.grafos.temasLigados(tema).map((l) => [l.tema, l.forca]) : [])
  const sem = fichas.map((f) => [f.id, ctx.sentido.relevancia(q, f.id)] as [string, number])
  const lex = ctx.catalogo.buscarMemorias(texto).filter((l) => fichas.some((f) => f.id === l.id))
  const rSem = posicoes(sem)
  const rLex = new Map(lex.map((l, i) => [l.id, i + 1]))
  const rDes = posicoes(fichas.map((f) => [f.id, ctx.sentido.cos(q, vDescr.get(f.id))]))
  const rrf = (id: string, comDescr: boolean): number =>
    1 / (K + rSem.get(id)!) + (rLex.has(id) ? 1 / (K + rLex.get(id)!) : 0) + (comDescr ? 1 / (K + rDes.get(id)!) : 0)
  const fatorTema = (f: FichaMemoria): number => (tema && f.tema === tema ? 1.25 : (ligados.get(f.tema) ?? 0) >= 0.55 ? 1.1 : 1)
  const fatorTempo = (f: FichaMemoria): number => PESO_NIVEL[f.nivel] * recencia(f) * (0.95 + 0.025 * (f.importancia - 1))
  // S7: as 3 melhores do S3 viram sementes do PageRank personalizado no grafo de memórias
  // (o mesmo da busca, etapa 3); a nota final soma o quanto cada memória "recebe" delas.
  const s3 = fichas.map((f) => [f.id, rrf(f.id, false)] as [string, number]).sort((a, b) => b[1] - a[1])
  const pr = pagerankPersonalizado(ctx.grafos.memorias, new Map(s3.slice(0, 3)))
  const maxPr = Math.max(1e-9, ...[...pr.values()])
  const notas: Record<Sinal, Array<[string, number]>> = {
    'S1 sentido': sem,
    'S2 palavras': fichas.map((f) => [f.id, rLex.has(f.id) ? 1 / rLex.get(f.id)! : 0]),
    'S3 sentido+palavras (RRF)': fichas.map((f) => [f.id, rrf(f.id, false)]),
    'S4 + tema': fichas.map((f) => [f.id, rrf(f.id, false) * fatorTema(f)]),
    'S5 + nível/data/importância': fichas.map((f) => [f.id, rrf(f.id, false) * fatorTema(f) * fatorTempo(f)]),
    'S6 + descrição': fichas.map((f) => [f.id, rrf(f.id, true) * fatorTema(f) * fatorTempo(f)]),
    'S7 S3 + grafo (PageRank)': fichas.map((f) => [f.id, rrf(f.id, false) * (1 + 0.5 * (pr.get(f.id) ?? 0) / maxPr)])
  }
  for (const g of c.esperadas.map((e) => (typeof e === 'string' ? [e] : e.umaDe))) {
    unidades++
    for (const s of SINAIS) {
      const rank = posicoes(notas[s])
      const melhor = Math.min(...g.map((id) => rank.get(id) ?? Infinity))
      if (melhor <= 8) soma[s].r8++
      if (melhor <= 20) soma[s].r20++
      if (Number.isFinite(melhor)) soma[s].mrr += 1 / melhor
    }
  }
}

const pct = (x: number): string => `${((x / Math.max(1, unidades)) * 100).toFixed(1)}%`
console.log(`\n## ${nome}: ${fichas.length} memórias · ${casos.length} pedidos · ${unidades} memórias certas`)
console.log('| Sinais | Certa nas 8 primeiras | Certa nas 20 primeiras | MRR |')
console.log('|---|---:|---:|---:|')
for (const s of SINAIS) console.log(`| ${s} | ${pct(soma[s].r8)} | ${pct(soma[s].r20)} | ${(soma[s].mrr / Math.max(1, unidades)).toFixed(3)} |`)
