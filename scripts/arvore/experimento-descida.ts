// Experimento 1 (D56, 0 tokens): a busca que DESCE pela árvore das memórias perde a memória certa?
// Monta a árvore em simulação (tema → subtemas pelo Louvain até ramos de ~15) e compara, por
// pedido com gabarito, a cobertura das memórias certas:
//   - DESCIDA seguindo 1, 2 ou 3 ramos por nível (as candidatas = memórias das folhas escolhidas);
//   - BUSCA ACHATADA com o MESMO número de candidatas (as N mais parecidas do acervo todo).
// "Memória certa fora do ramo" = esperada que a descida nem levantou.
//
//   npx esbuild scripts/arvore/experimento-descida.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.descida.tmp.mjs
//   node scripts/arvore/.descida.tmp.mjs --nome 592 --pasta <memorias> --casos <casos.json> [--cache-vetores <pasta>] [--max-ramo 15]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type Graph from 'graphology'
import louvain from 'graphology-communities-louvain'
import { lerCasos } from '../medicoes/avaliar-escolha-memorias-metricas'
import { PASTAS_GENERICAS } from '../../src/main/memoria/orquestracao/bibliotecario'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { media } from '../../src/main/memoria/orquestracao/sentido'

const arg = (k: string, def?: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  const v = i >= 0 ? process.argv[i + 1] : def
  if (v === undefined) throw new Error(`falta --${k}`)
  return v
}
const nome = arg('nome')
const pasta = resolve(arg('pasta'))
const casos = lerCasos(JSON.parse(readFileSync(resolve(arg('casos')), 'utf8').replace(/^﻿/, '')))
const MAX_RAMO = Number(arg('max-ramo', '15'))
const cacheDir = process.argv.includes('--cache-vetores') ? resolve(arg('cache-vetores')) : undefined

interface No {
  nome: string
  membros: string[]
  perfil: number[]
  filhos: No[]
}

function rng(semente: number): () => number {
  let a = semente >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const prep = await prepararBusca(pasta, { cacheDir, bibliotecario: { pastasGenericas: PASTAS_GENERICAS } })
const { fichas, sentido, grafos } = prep.ctx
const vet = (id: string): readonly number[] => sentido.vetor(id) ?? []
const perfilDe = (ids: string[]): number[] => media(ids.map(vet))
const cos = (a: readonly number[], b: readonly number[]): number => sentido.cos(a, b)

/** Divide um ramo grande pelo Louvain no subgrafo dele; grupos de < 3 vão para o filho mais parecido. */
function dividir(no: No, prof: number): void {
  if (no.membros.length <= MAX_RAMO || prof >= 4) return
  const sub = (grafos.memorias as Graph).copy()
  const dentro = new Set(no.membros)
  sub.forEachNode((n) => {
    if (!dentro.has(n)) sub.dropNode(n)
  })
  if (sub.size === 0) return
  const com = louvain(sub, { rng: rng(42), getEdgeWeight: 'peso' }) as Record<string, number>
  const grupos = new Map<number, string[]>()
  for (const id of no.membros) {
    const c = com[id] ?? -1
    grupos.set(c, [...(grupos.get(c) ?? []), id])
  }
  let grandes = [...grupos.values()].filter((g) => g.length >= 3)
  if (grandes.length < 2) return // não dá para dividir: fica folha
  const pequenos = [...grupos.values()].filter((g) => g.length < 3).flat()
  const perfis = grandes.map(perfilDe)
  for (const id of pequenos) {
    let melhor = 0
    perfis.forEach((p, i) => {
      if (cos(vet(id), p) > cos(vet(id), perfis[melhor])) melhor = i
    })
    grandes[melhor].push(id)
  }
  grandes = grandes.sort((a, b) => b.length - a.length)
  no.filhos = grandes.map((g, i) => ({ nome: `${no.nome}/${i + 1}`, membros: g, perfil: perfilDe(g), filhos: [] }))
  for (const f of no.filhos) dividir(f, prof + 1)
}

const porTema = new Map<string, string[]>()
for (const f of fichas) if (!f.sempre) porTema.set(f.tema, [...(porTema.get(f.tema) ?? []), f.id])
const raiz: No = { nome: 'raiz', membros: [], perfil: [], filhos: [] }
for (const [tema, ids] of porTema) raiz.filhos.push({ nome: tema, membros: ids, perfil: perfilDe(ids), filhos: [] })
for (const t of raiz.filhos) dividir(t, 1)

let folhas = 0
let profMax = 0
const tamanhos: number[] = []
const visitar = (n: No, p: number): void => {
  if (!n.filhos.length) {
    folhas++
    tamanhos.push(n.membros.length)
    profMax = Math.max(profMax, p)
  }
  for (const f of n.filhos) visitar(f, p + 1)
}
for (const t of raiz.filhos) visitar(t, 1)

/** Desce seguindo os `beam` melhores filhos (pelo perfil) em cada nível; devolve as memórias das folhas. */
function descer(q: readonly number[], beam: number): Set<string> {
  let fronteira = [raiz]
  const fim = new Set<string>()
  while (fronteira.length) {
    const prox: No[] = []
    for (const n of fronteira) {
      if (!n.filhos.length) {
        for (const id of n.membros) fim.add(id)
        continue
      }
      prox.push(...[...n.filhos].sort((a, b) => cos(q, b.perfil) - cos(q, a.perfil)).slice(0, beam))
    }
    fronteira = prox
  }
  return fim
}

const todos = fichas.filter((f) => !f.sempre).map((f) => f.id)
const linhas: Array<{ beam: number; cand: number; descida: number; achatada: number; foraDoRamo: number }> = []
for (const beam of [1, 2, 3]) {
  let somaCand = 0
  let acertoD = 0
  let acertoA = 0
  let unidades = 0
  let fora = 0
  let pedidos = 0
  for (const c of casos) {
    const grupos = c.esperadas.map((e) => (typeof e === 'string' ? [e] : e.umaDe))
    if (!grupos.length) continue
    pedidos++
    const texto = c.conversa ? `${c.pedido}\n${c.conversa.slice(-600)}` : c.pedido
    const q = await sentido.consulta(texto)
    const desc = descer(q, beam)
    const n = desc.size
    const achatada = new Set(todos.map((id) => [id, sentido.relevancia(q, id)] as const).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id]) => id))
    somaCand += n
    for (const g of grupos) {
      unidades++
      const naDescida = g.some((id) => desc.has(id))
      if (naDescida) acertoD++
      else fora++
      if (g.some((id) => achatada.has(id))) acertoA++
    }
  }
  linhas.push({ beam, cand: Math.round(somaCand / Math.max(1, pedidos)), descida: acertoD / unidades, achatada: acertoA / unidades, foraDoRamo: fora / unidades })
}

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`
console.log(`\n## ${nome}: ${todos.length} memórias · ${raiz.filhos.length} temas · ${folhas} folhas · profundidade ${profMax} · folha média ${(tamanhos.reduce((a, b) => a + b, 0) / Math.max(1, folhas)).toFixed(1)} (máx ${Math.max(...tamanhos)})`)
console.log('| Ramos seguidos | Candidatas (média) | Certa achada — descida | Certa achada — achatada (mesmo N) | Certa FORA do ramo |')
console.log('|---:|---:|---:|---:|---:|')
for (const l of linhas) console.log(`| ${l.beam} | ${l.cand} | ${pct(l.descida)} | ${pct(l.achatada)} | ${pct(l.foraDoRamo)} |`)
