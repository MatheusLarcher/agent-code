/**
 * O grafo das memórias com a busca acendendo por cima (D75): Graphology guarda o grafo, Sigma
 * desenha (WebGL). O quadro atual só muda cor, tamanho e rótulo pelos reducers — o desenho não
 * é refeito a cada passo.
 */
import { useEffect, useRef } from 'react'
import Graph from 'graphology'
import Sigma from 'sigma'
import type { EdgeDisplayData, NodeDisplayData } from 'sigma/types'
import type { GrafoMonitor } from '@shared/monitorMemorias'
import type { Marca, Quadro } from './quadros'

const PROMPT = '__prompt__'

function cssVar(nome: string, padrao: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(nome).trim()
  return /^#[0-9a-f]{3,8}$/i.test(v) ? v : padrao
}

export function GrafoBusca({ grafo, quadro }: { grafo: GrafoMonitor; quadro: Quadro | null }): JSX.Element {
  const caixa = useRef<HTMLDivElement>(null)
  const sigma = useRef<Sigma | null>(null)
  const atual = useRef<Quadro | null>(quadro)
  atual.current = quadro

  useEffect(() => {
    if (!caixa.current) return
    const cor = { ok: cssVar('--ok', '#7fae6f'), warn: cssVar('--warn', '#e0a458'), accent: cssVar('--accent', '#d97757'), texto: cssVar('--text', '#e8e6e3'), apagada: '#3a3d43', linha: '#4a4e55' }
    const corTema = new Map(grafo.temas.map((t) => [t.id, t.cor]))
    const temaDe = new Map(grafo.memorias.map((m) => [m.id, m.tema]))
    const g = new Graph({ type: 'undirected', multi: true })
    const xs = grafo.memorias.map((m) => m.x)
    for (const t of grafo.temas) g.addNode(`t:${t.id}`, { x: t.x, y: t.y, size: 6 + Math.sqrt(t.total) * 2, color: t.cor, label: `${t.id} (${t.total})`, tipo: 'tema' })
    for (const m of grafo.memorias) g.addNode(m.id, { x: m.x, y: m.y, size: 3 + m.importancia * 0.6, color: corTema.get(m.tema) ?? '#888', label: m.titulo, tipo: 'memoria' })
    const ys = grafo.memorias.map((m) => m.y)
    g.addNode(PROMPT, { x: Math.max(...xs, 0) + 6, y: (Math.min(...ys, 0) + Math.max(...ys, 0)) / 2, size: 12, color: cor.accent, label: 'PROMPT', tipo: 'prompt' })
    for (const m of grafo.memorias) g.addEdge(m.id, `t:${m.tema}`, { size: 0.5, color: cor.linha, tipo: 'tema' })
    for (const l of grafo.ligacoes) if (g.hasNode(l.a) && g.hasNode(l.b)) g.addEdge(l.a, l.b, { size: l.tipo === 'parecida' ? 0.4 : 1.2, color: l.tipo === 'contradiz' ? '#c0504d' : cor.linha, tipo: l.tipo })
    for (const m of grafo.memorias) g.addEdge(m.id, PROMPT, { size: 2.5, color: cor.ok, tipo: 'prompt' })

    const COR_MARCA: Record<Marca, string> = { palavra: cor.texto, pool: '', fraca: '', duvida: cor.warn, ia: cor.accent, forte: cor.ok, escolhida: cor.ok }
    const ROTULO: Partial<NodeDisplayData> = { labelColor: cor.texto, labelSize: 12, backdropColor: 'rgba(0,0,0,0)', backdropShadowBlur: 0, backdropShadowColor: 'rgba(0,0,0,0)' }
    const s = new Sigma(g, caixa.current, {
      settings: { itemSizesReference: 'screen', zoomToSizeRatioFunction: Math.sqrt, labelRenderedSizeThreshold: 14, stagePadding: 30, hideEdgesOnMove: false, enableCameraRotation: false },
      nodeReducer: (no) => {
        const q = atual.current
        const tipo = g.getNodeAttribute(no, 'tipo') as string
        const r: Partial<NodeDisplayData> = { ...ROTULO }
        if (!q) return r
        if (tipo === 'prompt') {
          r.labelVisibility = 'visible'
          if (!q.prompt.length) r.color = cor.apagada
          return r
        }
        if (tipo === 'tema') {
          const id = no.slice(2)
          if (q.tema && q.tema !== id) {
            r.color = cor.apagada
            r.labelVisibility = 'hidden'
          } else if (q.tema === id) {
            r.labelVisibility = 'visible'
            r.highlighted = true
          }
          return r
        }
        const marca = q.marcas.get(no)
        const foraDoTema = !!q.tema && temaDe.get(no) !== q.tema && temaDe.get(no) !== 'geral'
        if (!marca) {
          if (foraDoTema || q.marcas.size) {
            r.color = cor.apagada
            r.labelVisibility = 'hidden'
          }
          return r
        }
        const base = g.getNodeAttribute(no, 'size') as number
        const chance = q.chances.get(no) ?? 0
        r.size = marca === 'escolhida' ? base + 9 : marca === 'forte' ? base + 6 : marca === 'duvida' || marca === 'ia' ? base + 4 : marca === 'fraca' ? base + 1 + chance * 4 : marca === 'palavra' ? base + 2 : base
        if (COR_MARCA[marca]) r.color = COR_MARCA[marca]
        r.zIndex = 2
        if (marca !== 'pool' && marca !== 'palavra') r.labelVisibility = 'visible'
        if (marca === 'escolhida') r.highlighted = true
        return r
      },
      edgeReducer: (aresta) => {
        const q = atual.current
        const r: Partial<EdgeDisplayData> = {}
        if (!q) return r
        const tipo = g.getEdgeAttribute(aresta, 'tipo') as string
        const [a, b] = g.extremities(aresta)
        if (tipo === 'prompt') {
          if (!(q.prompt.includes(a) || q.prompt.includes(b))) r.visibility = 'hidden'
          else r.zIndex = 3
          return r
        }
        const acesa = q.marcas.has(a) && q.marcas.has(b)
        if (q.tema && !acesa && tipo !== 'tema') r.visibility = 'hidden'
        if (acesa) r.color = cor.texto
        return r
      }
    })
    sigma.current = s
    return () => {
      s.kill()
      sigma.current = null
    }
  }, [grafo])

  // A câmera vai até o tema escolhido (os rótulos deixam de se amontoar) e volta ao acervo todo
  // quando a execução recomeça. Só anima quando o tema muda.
  const temaFocado = useRef<string | null>(null)
  useEffect(() => {
    const s = sigma.current
    if (!s) return
    s.refresh()
    const tema = quadro?.tema ?? null
    if (tema === temaFocado.current) return
    temaFocado.current = tema
    const cam = s.getCamera()
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!tema) {
      void cam.reset({ duration: reduzir ? 0 : 500 })
      return
    }
    const d = s.getNodeDisplayData(`t:${tema}`)
    if (d) void cam.animate({ x: d.x, y: d.y, ratio: 0.45 }, { duration: reduzir ? 0 : 700 })
  }, [quadro])

  return <div ref={caixa} className="mm-grafo" role="img" aria-label="Grafo das memórias com a busca acendendo" />
}
