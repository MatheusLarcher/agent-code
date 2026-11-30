/**
 * O grafo das memórias para o Monitor (D73): um ponto por memória em volta do seu tema, as
 * ligações do grafo da busca (parecida, relacionada, contradiz, substitui) e as posições pelo
 * ForceAtlas2. Calculado uma vez por acervo preparado (a busca troca o contexto quando muda).
 */
import Graph from 'graphology'
import forceAtlas2 from 'graphology-layout-forceatlas2'
import type { GrafoMonitor } from '../../../shared/monitorMemorias'
import type { ContextoBusca } from './busca'
import { TEMA_GERAL } from './fichas'

// As mesmas cores do visualizador de grafo do projeto (scripts/visualizador-grafo/montar.ts).
const CORES = ['#2f5d8a', '#3f7f6e', '#8c6a2a', '#7b4f6e', '#56702f', '#9b4e3f', '#2f7a8c', '#6e6a3a', '#4a5f9a', '#8a5a3c']
const COR_GERAL = '#6b7280'
const prontos = new WeakMap<ContextoBusca, GrafoMonitor>()

/** Gerador com semente: o mesmo acervo dá sempre o mesmo desenho. */
function semente(s: number): () => number {
  let a = s >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function grafoDoMonitor(ctx: ContextoBusca): GrafoMonitor {
  const pronto = prontos.get(ctx)
  if (pronto) return pronto
  const fichas = ctx.fichas
  const contagem = new Map<string, number>()
  for (const f of fichas) contagem.set(f.tema, (contagem.get(f.tema) ?? 0) + 1)
  const nomes = [...contagem.keys()].sort((a, b) => (a === TEMA_GERAL ? 1 : b === TEMA_GERAL ? -1 : contagem.get(b)! - contagem.get(a)! || a.localeCompare(b)))
  const rnd = semente(42)
  const g = new Graph({ type: 'undirected' })
  nomes.forEach((t, i) => {
    const ang = (2 * Math.PI * i) / Math.max(1, nomes.length)
    g.addNode(`t:${t}`, { x: 10 * Math.cos(ang), y: 10 * Math.sin(ang), size: 4 })
  })
  for (const f of fichas) {
    const tema = g.getNodeAttributes(`t:${f.tema}`) as { x: number; y: number }
    g.addNode(f.id, { x: tema.x + rnd() * 2 - 1, y: tema.y + rnd() * 2 - 1, size: 1 })
    g.addEdge(f.id, `t:${f.tema}`, { weight: 3 })
  }
  const ligacoes: GrafoMonitor['ligacoes'] = []
  ctx.grafos.memorias.forEachEdge((_e, attr, a, b) => {
    if (!g.hasNode(a) || !g.hasNode(b)) return
    const tipo = String((attr as { tipo?: unknown }).tipo ?? 'parecida')
    ligacoes.push({ a, b, tipo })
    if (!g.hasEdge(a, b)) g.addEdge(a, b, { weight: tipo === 'parecida' ? 0.5 : 1 })
  })
  forceAtlas2.assign(g, { iterations: 300, settings: { ...forceAtlas2.inferSettings(g), gravity: 1, scalingRatio: 6 }, getEdgeWeight: 'weight' })
  const pos = (id: string): { x: number; y: number } => {
    const a = g.getNodeAttributes(id) as { x: number; y: number }
    return { x: Math.round(a.x * 100) / 100, y: Math.round(a.y * 100) / 100 }
  }
  const out: GrafoMonitor = {
    temas: nomes.map((t, i) => ({ id: t, cor: t === TEMA_GERAL ? COR_GERAL : CORES[i % CORES.length], total: contagem.get(t)!, ...pos(`t:${t}`) })),
    memorias: fichas.map((f) => ({ id: f.id, tema: f.tema, nivel: f.nivel, importancia: f.importancia, titulo: f.titulo || f.id, categoria: f.categoria ?? null, ...pos(f.id) })),
    ligacoes
  }
  prontos.set(ctx, out)
  return out
}
