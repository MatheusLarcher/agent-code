/**
 * A árvore em degraus de uma seleção de memórias, como o usuário escolheu ver (29/11): de cima para
 * baixo — mensagem, palavras-chave, tema, um degrau por linha (observações/fast, curto, médio,
 * longo, regras gerais), decisão, IA, prompt. Sem física, sem linhas cruzando.
 * Puro: cada linha diz em que quadro da animação aparece (mesma ordem de montarQuadros).
 */
import { grupoDaMemoria, type ExecucaoMonitor, type GrafoMonitor } from '@shared/monitorMemorias'

export type TipoChance = 'forte' | 'duvida' | 'fraca'
export interface Etiqueta {
  id: string
  nome: string
  chance?: number
  tipo?: TipoChance
  escolhida?: boolean
  /** Só nos testes: era a resposta certa. */
  certa?: boolean
  /** Nível (observacao, fast, curto, medio, longo) e grupo do tipo (regra, projeto…), para símbolo e cor. */
  nivel?: string
  grupo?: string
  /** Olhada pela descida (uma das melhores do degrau). As outras do degrau aparecem apagadas. */
  avaliada?: boolean
  /** Etiqueta de tema (não memória): os temas que perderam a votação. */
  tema?: boolean
  /** Na lista da IA: memória de outro assunto, a rede de segurança (D84). */
  foraDoTema?: boolean
}
export interface LinhaArvore {
  chave: string
  tipo: 'mensagem' | 'palavras' | 'tema' | 'degrau' | 'decisao' | 'ia' | 'prompt'
  titulo: string
  texto?: string
  ms: number | null
  etiquetas: Etiqueta[]
  /** 'parou' = o degrau onde o algoritmo achou algo forte; 'pulado' = nem precisou olhar. */
  estado?: 'parou' | 'pulado' | 'vazio' | 'duvida' | 'nada'
  /** Quadro da animação em que a linha aparece. */
  quadro: number
}

const DEGRAUS: ReadonlyArray<[string, string]> = [
  ['observacao-fast', 'Observações e fast'],
  ['curto', 'Curto (até 7 dias)'],
  ['medio', 'Médio (até 60 dias)'],
  ['longo', 'Longo (mais de 60 dias)'],
  ['geral', 'Regras gerais']
]

/** "gabarito/pregao-continua.md" → "pregao continua". */
export const nomeDaMemoria = (id: string): string => (id.split('/').pop() ?? id).replace(/\.md$/i, '').replace(/[-_]+/g, ' ')

/** Tempo sempre em segundos (pedido do usuário): abaixo de 1 s mostra "< 1 seg"; acima, com uma casa ("2,5 seg"). */
export function segundos(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return ''
  if (ms < 1000) return '< 1 seg'
  return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} seg`
}

const tipoDe = (c: number): TipoChance => (c >= 0.8 ? 'forte' : c >= 0.5 ? 'duvida' : 'fraca')

/** Os níveis de cada degrau (o 'geral' é por tema, não por nível). */
const NIVEIS_DO_DEGRAU: Record<string, readonly string[]> = { 'observacao-fast': ['observacao', 'fast'], curto: ['curto'], medio: ['medio'], longo: ['longo'] }

/**
 * `grafo` (opcional) dá o título, o nível e o tipo de cada memória, e completa os degraus que a
 * descida nem precisou olhar (pedido do usuário: a árvore completa, até de quem não foi escolhido).
 */
export function linhasDaArvore(e: ExecucaoMonitor, grafo: GrafoMonitor | null = null): LinhaArvore[] {
  const info = new Map((grafo?.memorias ?? []).map((m) => [m.id, m]))
  const enviadas = new Set(e.enviadas ?? [])
  const certas = new Set(e.esperadas ?? [])
  const etiqueta = (id: string, chance?: number | null): Etiqueta => ({
    id,
    nome: info.get(id)?.titulo ?? nomeDaMemoria(id),
    ...(info.get(id) ? { nivel: info.get(id)!.nivel, grupo: grupoDaMemoria(info.get(id)!.categoria) } : {}),
    ...(chance != null ? { chance, tipo: tipoDe(chance) } : {}),
    ...(enviadas.has(id) ? { escolhida: true } : {}),
    ...(certas.has(id) ? { certa: true } : {})
  })
  let q = 0
  let temaEscolhido: string | null = null
  let temasDaIA: string[] = []
  const topo: LinhaArvore[] = [{ chave: 'mensagem', tipo: 'mensagem', titulo: 'Mensagem', texto: e.pedido || '(vazia)', ms: 0, etiquetas: [], quadro: q }]
  const degraus = new Map<string, LinhaArvore>()
  let decisao: LinhaArvore | null = null
  for (const p of e.passos) {
    q++
    const d = p.dados
    if (p.etapa === 'palavras-chave') {
      const ps = (d.palavras as Array<{ palavra: string }> | undefined) ?? []
      topo.push({ chave: 'palavras', tipo: 'palavras', titulo: 'Palavras-chave', texto: ps.length ? ps.map((k) => k.palavra).join(', ') : 'nenhuma que o acervo conheça', ms: p.ms, etiquetas: [], quadro: q })
    } else if (p.etapa === 'tema') {
      const tema = (d.tema as string | null) ?? null
      const por = d.por === 'palavras-chave' ? 'por uma palavra da mensagem' : d.por === 'conversa' ? 'o tema que a conversa já tinha' : d.por === 'busca' ? 'pelas 5 memórias mais parecidas' : ''
      const segundo = ((d.temasIA as string[] | null) ?? []).slice(1)
      temaEscolhido = tema
      temasDaIA = ((d.temasIA as string[] | null) ?? (tema ? [tema] : []))
      // Os temas da votação, inclusive os que perderam (árvore completa).
      const votos = Object.entries((d.votos as Record<string, number> | undefined) ?? {})
      topo.push({
        chave: 'tema', tipo: 'tema', titulo: 'Tema',
        texto: tema ? `${tema}${por ? ` · ${por}` : ''}${segundo.length ? ` · votação apertada: a IA também olha ${segundo.join(', ')}` : ''}` : 'nenhum: procura no acervo todo',
        ms: p.ms,
        etiquetas: votos.map(([t, v]) => ({ id: `tema:${t}`, nome: `${t} · ${v} voto${v === 1 ? '' : 's'}`, tema: true, ...(t === tema ? { escolhida: true } : {}) })),
        quadro: q
      })
    } else if (p.etapa === 'degrau') {
      const cands = (d.candidatas as Array<{ id: string; chance: number }> | undefined) ?? []
      const avaliadas = new Set(cands.map((c) => c.id))
      // Todas as memórias do degrau (registros antigos só têm as candidatas).
      const todas = (d.todas as Array<{ id: string; chance: number | null }> | undefined) ?? cands
      const res = String(d.resultado)
      const n = Number(d.memorias ?? 0)
      degraus.set(String(d.degrau), {
        chave: `degrau-${d.degrau}`,
        tipo: 'degrau',
        titulo: '',
        texto: (d.semLigacaoAoPedido as string[] | undefined)?.length && res !== 'forte'
          ? `${n} memória(s) · forte só pela conversa, sem ligação com o pedido — a IA decide`
          : res === 'vazio' ? 'nenhuma memória neste nível' : res === 'forte' ? `${n} memória(s) · achou com certeza — PAROU AQUI` : res === 'duvida' ? `${n} memória(s) · só dúvida, desce` : res === 'fora-da-busca' ? `${n} memória(s) · nenhuma parecida com a mensagem, desce` : `${n} memória(s) · nada forte, desce`,
        ms: p.ms,
        etiquetas: todas.map((c) => ({ ...etiqueta(c.id, c.chance), ...(avaliadas.has(c.id) ? { avaliada: true } : {}) })),
        estado: res === 'forte' ? 'parou' : res === 'vazio' ? 'vazio' : res === 'duvida' ? 'duvida' : 'nada',
        quadro: q
      })
    } else if (p.etapa === 'decisao') {
      decisao = { chave: 'decisao', tipo: 'decisao', titulo: 'Decisão', texto: d.precisaIA ? 'nada forte → a IA decide' : 'o algoritmo decidiu sozinho, sem IA', ms: p.ms, etiquetas: ((d.injetar as string[] | undefined) ?? []).map((id) => etiqueta(id)), quadro: q }
    }
  }
  const qDecisao = decisao?.quadro ?? q
  const linhas: LinhaArvore[] = [...topo]
  if (degraus.size || decisao) {
    for (const [id, nome] of DEGRAUS) {
      const l = degraus.get(id)
      // Degrau que a descida nem olhou: mostra mesmo assim as memórias dele (do grafo), apagadas.
      const doGrafo = (grafo?.memorias ?? []).filter((m) => (id === 'geral' ? m.tema === 'geral' : m.tema === temaEscolhido && !!NIVEIS_DO_DEGRAU[id]?.includes(m.nivel)))
      linhas.push(l ? { ...l, titulo: nome } : { chave: `degrau-${id}`, tipo: 'degrau', titulo: nome, texto: doGrafo.length ? `${doGrafo.length} memória(s) · não precisou olhar` : 'não precisou olhar', ms: null, etiquetas: doGrafo.map((m) => etiqueta(m.id)), estado: 'pulado', quadro: qDecisao })
    }
  }
  if (decisao) linhas.push(decisao)
  if (e.ia) {
    q++
    linhas.push({ chave: 'ia', tipo: 'ia', titulo: `IA (${e.ia.modelo})`, texto: e.ia.escolhidas?.length ? `viu ${e.ia.candidatas.length} candidatas e escolheu` : `viu ${e.ia.candidatas.length} e decidiu não mandar nenhuma`, ms: e.msTotal ?? null, etiquetas: e.ia.candidatas.map((id) => {
        const t = info.get(id)?.tema
        const fora = !!t && temasDaIA.length > 0 && t !== 'geral' && !temasDaIA.includes(t)
        return { ...etiqueta(id), escolhida: !!e.ia?.escolhidas?.includes(id), ...(fora ? { foraDoTema: true } : {}) }
      }), quadro: q })
  }
  if (e.enviadas !== undefined) {
    q++
    linhas.push({ chave: 'prompt', tipo: 'prompt', titulo: 'Entrou no prompt', texto: e.enviadas?.length ? undefined : e.enviadas === null ? 'sem decisão: voltou ao seletor antigo' : 'nenhuma memória', ms: e.msTotal ?? null, etiquetas: (e.enviadas ?? []).map((id) => ({ ...etiqueta(id), escolhida: true })), quadro: q })
  }
  return linhas
}

/** Os quadros da linha do tempo (tocar/pausar): um por passo, com o título e o tempo real. */
export function quadrosDaArvore(linhas: readonly LinhaArvore[]): Array<{ titulo: string; ms: number | null }> {
  const out: Array<{ titulo: string; ms: number | null }> = []
  for (const l of linhas) {
    if (out[l.quadro]) continue
    out[l.quadro] = { titulo: l.tipo === 'degrau' ? `${l.titulo}: ${l.texto ?? ''}` : l.texto ? `${l.titulo}: ${l.texto}` : l.titulo, ms: l.ms }
  }
  return out.filter(Boolean)
}
