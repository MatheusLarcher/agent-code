/**
 * O grafo das memórias com a busca acendendo por cima (D75): Graphology guarda o grafo, Sigma
 * desenha (WebGL). O quadro atual só muda cor, tamanho e rótulo pelos reducers — o desenho não
 * é refeito a cada passo.
 * Ao entrar num tema, as memórias dele vão para os anéis da descida (aneis.ts): um anel por
 * degrau, que acende de dentro para fora. Nomes só do que importa no passo e do que está sob o mouse.
 */
import { Component, useEffect, useRef, type ReactNode } from 'react'
import Graph from 'graphology'
import Sigma from 'sigma'
import { animateNodes } from 'sigma/utils'
import type { EdgeDisplayData, NodeDisplayData } from 'sigma/types'
import type { GrafoMonitor } from '@shared/monitorMemorias'
import { DEGRAUS, posicoesEmAneis, unidadeDosAneis, type Aneis } from './aneis'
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
  const aneis = useRef<Aneis | null>(null)
  const original = useRef(new Map<string, { x: number; y: number }>())
  const cancelarAnimacao = useRef<(() => void) | null>(null)
  const temaFocado = useRef<string | null>(null)

  useEffect(() => {
    if (!caixa.current) return
    const cor = {
      ok: cssVar('--ok', '#7fae6f'),
      warn: cssVar('--warn', '#e0a458'),
      accent: cssVar('--accent', '#d97757'),
      texto: cssVar('--text', '#e8e6e3'),
      muted: cssVar('--muted', '#9a9a9a'),
      apagada: '#3a3d43',
      linha: '#4a4e55'
    }
    const corTema = new Map(grafo.temas.map((t) => [t.id, t.cor]))
    const temaDe = new Map(grafo.memorias.map((m) => [m.id, m.tema]))
    const g = new Graph({ type: 'undirected', multi: true })
    const xs = grafo.memorias.map((m) => m.x)
    for (const t of grafo.temas) g.addNode(`t:${t.id}`, { x: t.x, y: t.y, size: 6 + Math.sqrt(t.total) * 2, color: t.cor, label: `${t.id} (${t.total})`, tipo: 'tema' })
    for (const m of grafo.memorias) g.addNode(m.id, { x: m.x, y: m.y, size: 3 + m.importancia * 0.6, color: corTema.get(m.tema) ?? '#888', label: m.titulo, tipo: 'memoria' })
    original.current = new Map(grafo.memorias.map((m) => [m.id, { x: m.x, y: m.y }]))
    const ys = grafo.memorias.map((m) => m.y)
    g.addNode(PROMPT, { x: Math.max(...xs, 0) + 6, y: (Math.min(...ys, 0) + Math.max(...ys, 0)) / 2, size: 12, color: cor.accent, label: 'PROMPT', tipo: 'prompt' })
    for (const m of grafo.memorias) g.addEdge(m.id, `t:${m.tema}`, { size: 0.5, color: cor.linha, tipo: 'tema' })
    for (const l of grafo.ligacoes) if (g.hasNode(l.a) && g.hasNode(l.b)) g.addEdge(l.a, l.b, { size: l.tipo === 'parecida' ? 0.4 : 1.2, color: l.tipo === 'contradiz' ? '#c0504d' : cor.linha, tipo: l.tipo })
    for (const m of grafo.memorias) g.addEdge(m.id, PROMPT, { size: 2.5, color: cor.ok, tipo: 'prompt' })

    let sobMouse: string | null = null
    const COR_MARCA: Record<Marca, string> = { palavra: cor.texto, pool: '', fraca: '', duvida: cor.warn, ia: cor.accent, forte: cor.ok, escolhida: cor.ok }
    const ROTULO: Partial<NodeDisplayData> = { labelColor: cor.texto, labelSize: 12, backdropColor: 'rgba(0,0,0,0)', backdropShadowBlur: 0, backdropShadowColor: 'rgba(0,0,0,0)' }
    const s = new Sigma(g, caixa.current, {
      settings: { allowInvalidContainer: true, itemSizesReference: 'screen', zoomToSizeRatioFunction: Math.sqrt, labelRenderedSizeThreshold: 14, stagePadding: 30, hideEdgesOnMove: false, enableCameraRotation: false },
      nodeReducer: (no) => {
        const q = atual.current
        const tipo = g.getNodeAttribute(no, 'tipo') as string
        const r: Partial<NodeDisplayData> = { ...ROTULO }
        // Memória só mostra o nome quando importa no passo (abaixo) ou sob o mouse: nada de nomes encavalados.
        if (tipo === 'memoria') r.labelVisibility = no === sobMouse ? 'visible' : 'hidden'
        if (no === sobMouse) {
          r.highlighted = true
          r.zIndex = 4
        }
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
          if (foraDoTema || q.marcas.size) r.color = cor.apagada
          return r
        }
        const base = g.getNodeAttribute(no, 'size') as number
        const chance = q.chances.get(no) ?? 0
        r.size = marca === 'escolhida' ? base + 9 : marca === 'forte' ? base + 6 : marca === 'duvida' || marca === 'ia' ? base + 4 : marca === 'fraca' ? base + 1 + chance * 4 : marca === 'palavra' ? base + 2 : base
        if (COR_MARCA[marca]) r.color = COR_MARCA[marca]
        r.zIndex = Math.max(r.zIndex ?? 0, 2)
        // Nome fixo só no que decide (escolhida, forte, dúvida); as que só a IA viu mostram ao passar o mouse.
        if (marca === 'escolhida' || marca === 'forte' || marca === 'duvida') r.labelVisibility = 'visible'
        if (marca === 'escolhida') r.highlighted = true
        return r
      },
      edgeReducer: (aresta) => {
        const q = atual.current
        const r: Partial<EdgeDisplayData> = {}
        const tipo = g.getEdgeAttribute(aresta, 'tipo') as string
        const [a, b] = g.extremities(aresta)
        if (sobMouse !== null && (a === sobMouse || b === sobMouse) && tipo !== 'prompt') {
          r.color = cor.texto
          r.zIndex = 3
          return r
        }
        // Linha até o PROMPT só para o que entrou nele (antes: sem passo escolhido, todas apareciam em leque).
        if (tipo === 'prompt') {
          if (!q || !(q.prompt.includes(a) || q.prompt.includes(b))) r.visibility = 'hidden'
          else r.zIndex = 3
          return r
        }
        if (!q) return r
        // Com um tema em foco, só as linhas até ELE (as regras gerais no anel de fora não puxam linha até o tema "geral").
        if (q.tema && tipo === 'tema' && a !== `t:${q.tema}` && b !== `t:${q.tema}`) {
          r.visibility = 'hidden'
          return r
        }
        const acesa = q.marcas.has(a) && q.marcas.has(b)
        if (q.tema && !acesa && tipo !== 'tema') r.visibility = 'hidden'
        if (acesa) r.color = cor.texto
        return r
      }
    })

    s.on('enterNode', ({ node }) => {
      sobMouse = node
      s.refresh({ skipIndexation: true })
    })
    s.on('leaveNode', () => {
      sobMouse = null
      s.refresh({ skipIndexation: true })
    })

    // Anéis da descida, desenhados por baixo das ligações; o degrau atual acende.
    // Sigma 4 desenha tudo numa camada WebGL só ("stage"): os anéis vão por baixo dela.
    const tela = s.createCanvas('aneis', { beforeLayer: 'stage' })
    const fonte = getComputedStyle(document.body).fontFamily || 'sans-serif'
    s.on('afterRender', () => {
      const ctx = tela.getContext('2d')
      if (!ctx) return
      const { width, height } = s.getDimensions()
      const pr = window.devicePixelRatio || 1
      if (tela.width !== Math.round(width * pr) || tela.height !== Math.round(height * pr)) {
        tela.width = Math.round(width * pr)
        tela.height = Math.round(height * pr)
        tela.style.width = `${width}px`
        tela.style.height = `${height}px`
      }
      ctx.setTransform(pr, 0, 0, pr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const an = aneis.current
      if (!an) return
      const c = s.graphToViewport(an.centro)
      const degrau = atual.current?.degrau ?? null
      DEGRAUS.forEach((d, i) => {
        const borda = s.graphToViewport({ x: an.centro.x + an.raios[i], y: an.centro.y })
        const raio = Math.hypot(borda.x - c.x, borda.y - c.y)
        const ativo = d.id === degrau
        ctx.beginPath()
        ctx.arc(c.x, c.y, raio, 0, 2 * Math.PI)
        ctx.lineWidth = ativo ? 2 : 1
        ctx.strokeStyle = ativo ? cor.accent : cor.linha
        ctx.setLineDash(an.contagem[i] ? [] : [3, 4])
        ctx.stroke()
        ctx.setLineDash([])
        // Anéis muito juntos na tela (tema pequeno ou longe): só o nome do degrau atual, para não empilhar.
        if (!ativo && raio / (i + 1) < 16) return
        ctx.font = `${ativo ? 600 : 400} 11px ${fonte}`
        ctx.fillStyle = ativo ? cor.accent : cor.muted
        ctx.textAlign = 'center'
        ctx.fillText(`${d.nome} · ${an.contagem[i] || 'vazio'}`, c.x, c.y - raio - 5)
      })
    })

    sigma.current = s
    return () => {
      cancelarAnimacao.current?.()
      s.kill()
      sigma.current = null
      aneis.current = null
      temaFocado.current = null
    }
  }, [grafo])

  // Ao trocar de tema: as memórias do tema vão para os anéis, as do anterior voltam ao lugar, e a
  // câmera enquadra os anéis. Volta ao acervo todo quando a execução recomeça.
  useEffect(() => {
    const s = sigma.current
    if (!s) return
    s.refresh({ skipIndexation: true })
    const tema = quadro?.tema ?? null
    if (tema === temaFocado.current) return
    temaFocado.current = tema
    const g = s.getGraph()
    const reduzir = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const novo = tema ? posicoesEmAneis(grafo, tema) : null
    const alvo: Record<string, { x: number; y: number }> = {}
    for (const id of Object.keys(aneis.current?.pos ?? {})) {
      const o = original.current.get(id)
      if (o) alvo[id] = o
    }
    Object.assign(alvo, novo?.pos ?? {})
    aneis.current = novo
    cancelarAnimacao.current?.()
    cancelarAnimacao.current = null
    if (Object.keys(alvo).length) {
      if (reduzir) for (const [id, p] of Object.entries(alvo)) g.mergeNodeAttributes(id, p)
      else cancelarAnimacao.current = animateNodes(g, alvo, { duration: 600, easing: 'quadraticInOut' })
    }
    const cam = s.getCamera()
    if (!novo) {
      void cam.reset({ duration: reduzir ? 0 : 500 })
      return
    }
    // Enquadra o anel de fora com folga (a razão da câmera é relativa ao acervo inteiro).
    const extensao = unidadeDosAneis(grafo) / 0.05
    const ratio = Math.min(0.8, Math.max(0.15, (novo.raios[novo.raios.length - 1] * 2 * 1.35) / extensao))
    const d = s.getNodeDisplayData(`t:${tema}`)
    if (d) void cam.animate({ x: d.x, y: d.y, ratio }, { duration: reduzir ? 0 : 700 })
  }, [quadro, grafo])

  return <div ref={caixa} className="mm-grafo" role="img" aria-label="Grafo das memórias: ao entrar num tema, as memórias dele ficam em anéis por degrau da descida" />
}

/** Falha no desenho do grafo (WebGL, Sigma) vira um aviso no lugar dele — nunca o app em branco. */
export class GrafoProtegido extends Component<{ children: ReactNode }, { erro: string | null }> {
  state: { erro: string | null } = { erro: null }

  static getDerivedStateFromError(e: unknown): { erro: string } {
    return { erro: e instanceof Error ? e.message : String(e) }
  }

  render(): ReactNode {
    if (!this.state.erro) return this.props.children
    return (
      <p className="mm-erro" role="alert">
        O grafo não pôde ser desenhado: {this.state.erro}. O resto do Monitor continua funcionando.
      </p>
    )
  }
}
