/**
 * Modelo de decisão da escolha de memórias (P63, arquitetura da busca §3 E3–E4).
 *
 * Por candidata: características tiradas dos mesmos sinais que ordenam as 8 candidatas (palavras e
 * sentido do pedido e da conversa, tema, importância, idade) → chance de 0 a 1 por uma regressão
 * logística treinada fora do app (scripts/arvore/cascata.py) e exportada como JSON.
 * Cascata: certeza alta → vai; todas baixas → nenhuma; senão, dúvida (Sonnet decide).
 *
 * Por ora roda SÓ EM OBSERVAÇÃO (decisão do usuário, 28/11): o Sonnet continua decidindo; o modelo
 * registra o que teria feito, para diagnosticar e ganhar rótulos no uso real.
 * Funções puras: o exportador da base de treino e o app usam as mesmas — o treino vê exatamente
 * os números que o app calcula.
 */
import type { ContextoBusca } from './busca'
import type { FichaMemoria } from './fichas'

/** Modelo de sentido medido (D58/D60): o e5 achou mais que o MiniLM do ordenador. */
export const ESCOLHA_NOVA_SENTIDO = 'Xenova/multilingual-e5-small'
export const ESCOLHA_NOVA_CANDIDATAS = 8
const RRF_K = 10
/** Peso do assunto da conversa contra o pedido sozinho (calibrar-conversa, 28/11). */
export const PESO_CONVERSA = 0.75
const DIA_MS = 86_400_000
const SEM_POSICAO = 99

/** Ordem fixa: é o contrato com o treino (CSV e JSON do modelo). */
export const CARACTERISTICAS_ESCOLHA = [
  'rrf', // nota combinada da busca
  'razaoRrf', // nota ÷ a da 1ª candidata
  'posicao', // 1 = melhor
  'cosPedido', // sentido do pedido (maior entre texto e gatilhos)
  'cosConversa', // sentido da conversa (0 sem conversa)
  'gapCos', // melhor cosPedido entre as candidatas − o dela
  'rSemPedido',
  'rLexPedido',
  'rSemConversa',
  'rLexConversa',
  'palavrasNorm', // nota por palavras do pedido ÷ a melhor
  'temaDaConversa', // 1 se o tema dela é o mais comum entre as 5 primeiras
  'geral', // tema "geral" (D33)
  'importancia',
  'idade', // dias desde a última data conhecida (máx. 365)
  'observacao',
  'temConversa',
  'palavrasPedido',
  'melhorCos'
] as const
export type CaracteristicaEscolha = (typeof CARACTERISTICAS_ESCOLHA)[number]

export interface CandidataComSinais {
  ficha: FichaMemoria
  rrf: number
  f: Record<CaracteristicaEscolha, number>
}

const inv = (r: number | undefined): number => (r ? 1 / (RRF_K + r) : 0)

/** Posição (1 = melhor) de cada id, maior nota primeiro. */
function posicoes(itens: ReadonlyArray<[string, number]>): Map<string, number> {
  return new Map([...itens].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id], i) => [id, i + 1]))
}

/**
 * As n melhores candidatas (palavras e sentido do pedido meio a meio; havendo conversa, os dela com
 * peso 0,75 — D61) e as características de cada uma. Sem as `sempre` (entram por fora) e sem as
 * aposentadas (`substitui`).
 */
export async function candidatasComSinais(pedido: string, conversa: string, ctx: ContextoBusca, n: number): Promise<CandidataComSinais[]> {
  const aposentadas = ctx.grafos.aposentadas()
  const pool = ctx.fichas.filter((f) => !f.sempre && !aposentadas.has(f.id))
  const ids = new Set(pool.map((f) => f.id))
  const sinais = async (texto: string) => {
    const q = await ctx.sentido.consulta(texto)
    const lex = ctx.catalogo.buscarMemorias(texto).filter((l) => ids.has(l.id))
    const cos = new Map(pool.map((f) => [f.id, ctx.sentido.relevancia(q, f.id)]))
    return { cos, sem: posicoes([...cos]), lex: new Map(lex.map((l, i) => [l.id, i + 1])), notaLex: new Map(lex.map((l) => [l.id, l.nota])), maxLex: lex[0]?.nota ?? 0 }
  }
  const p = await sinais(pedido)
  const c = conversa.trim() ? await sinais(conversa) : null
  const peso = c ? PESO_CONVERSA : 0
  const nota = (id: string): number =>
    (1 - peso) * (0.5 * inv(p.sem.get(id)) + 0.5 * inv(p.lex.get(id))) + (c ? peso * (0.5 * inv(c.sem.get(id)) + 0.5 * inv(c.lex.get(id))) : 0)
  const top = pool
    .map((ficha) => ({ ficha, rrf: nota(ficha.id) }))
    .sort((a, b) => b.rrf - a.rrf || a.ficha.id.localeCompare(b.ficha.id))
    .slice(0, n)
  if (!top.length) return []
  const topRrf = top[0].rrf || 1
  const melhorCos = Math.max(...top.map((x) => p.cos.get(x.ficha.id) ?? 0))
  const porSentido = [...top].sort((a, b) => ((c ?? p).cos.get(b.ficha.id) ?? 0) - ((c ?? p).cos.get(a.ficha.id) ?? 0)).slice(0, 5)
  const contagem = new Map<string, number>()
  for (const x of porSentido) contagem.set(x.ficha.tema, (contagem.get(x.ficha.tema) ?? 0) + 1)
  const temaConversa = [...contagem].sort((a, b) => b[1] - a[1])[0]?.[0]
  const palavrasPedido = pedido.split(/\s+/).filter(Boolean).length
  return top.map((x, i) => {
    const id = x.ficha.id
    const t = Math.max(x.ficha.modificadaEm ?? -Infinity, x.ficha.criadaEm ?? -Infinity)
    const cosPedido = p.cos.get(id) ?? 0
    return {
      ficha: x.ficha,
      rrf: x.rrf,
      f: {
        rrf: x.rrf,
        razaoRrf: x.rrf / topRrf,
        posicao: i + 1,
        cosPedido,
        cosConversa: c?.cos.get(id) ?? 0,
        gapCos: melhorCos - cosPedido,
        rSemPedido: p.sem.get(id) ?? SEM_POSICAO,
        rLexPedido: p.lex.get(id) ?? SEM_POSICAO,
        rSemConversa: c?.sem.get(id) ?? SEM_POSICAO,
        rLexConversa: c?.lex.get(id) ?? SEM_POSICAO,
        palavrasNorm: p.maxLex > 0 ? (p.notaLex.get(id) ?? 0) / p.maxLex : 0,
        temaDaConversa: x.ficha.tema === temaConversa ? 1 : 0,
        geral: x.ficha.tema === 'geral' ? 1 : 0,
        importancia: x.ficha.importancia,
        idade: Number.isFinite(t) ? Math.min(365, Math.max(0, (ctx.hoje - t) / DIA_MS)) : 365,
        observacao: x.ficha.nivel === 'observacao' ? 1 : 0,
        temConversa: c ? 1 : 0,
        palavrasPedido,
        melhorCos
      }
    }
  })
}

export interface ModeloEscolha {
  tipo: 'logistica'
  versao: string
  caracteristicas: string[]
  media: number[]
  escala: number[]
  pesos: number[]
  vies: number
  /** Cascata: abaixo disto em todas → nenhuma; a partir de `alto` → vai; entre os dois → dúvida. */
  baixo: number
  alto: number
  max: number
}

export function lerModeloEscolha(raw: unknown): ModeloEscolha {
  const m = raw as ModeloEscolha
  const n = CARACTERISTICAS_ESCOLHA.length
  if (m?.tipo !== 'logistica' || m.caracteristicas?.join() !== CARACTERISTICAS_ESCOLHA.join() || [m.media, m.escala, m.pesos].some((v) => v?.length !== n))
    throw new Error('modelo de escolha incompatível com as características do app')
  return m
}

export function chance(m: ModeloEscolha, f: Record<CaracteristicaEscolha, number>): number {
  let z = m.vies
  CARACTERISTICAS_ESCOLHA.forEach((k, i) => (z += m.pesos[i] * ((f[k] - m.media[i]) / (m.escala[i] || 1))))
  return 1 / (1 + Math.exp(-z))
}

export type DecisaoModelo = { tipo: 'nenhuma' | 'vai' | 'duvida'; ids: string[]; chances: Record<string, number> }

export function decidirComModelo(m: ModeloEscolha, cands: readonly CandidataComSinais[]): DecisaoModelo {
  const chances = Object.fromEntries(cands.map((c) => [c.ficha.id, Number(chance(m, c.f).toFixed(4))]))
  const v = Object.values(chances)
  if (!v.length || Math.max(...v) < m.baixo) return { tipo: 'nenhuma', ids: [], chances }
  if (v.some((p) => p >= m.baixo && p < m.alto)) return { tipo: 'duvida', ids: [], chances }
  const ids = Object.entries(chances).filter(([, p]) => p >= m.alto).sort((a, b) => b[1] - a[1]).slice(0, m.max).map(([id]) => id)
  return { tipo: 'vai', ids, chances }
}

/** Regra do grafo (E2): duas memórias que se contradizem nunca vão juntas — fica a mais nova. */
export function semContradicao(ids: readonly string[], ctx: ContextoBusca): string[] {
  const porId = new Map(ctx.fichas.map((f) => [f.id, f]))
  const data = (id: string): number => Math.max(porId.get(id)?.modificadaEm ?? -Infinity, porId.get(id)?.criadaEm ?? -Infinity)
  const fora = new Set<string>()
  for (const a of ids)
    for (const b of ctx.grafos.contradiz(a))
      if (ids.includes(b) && !fora.has(a) && !fora.has(b)) fora.add(data(a) >= data(b) ? b : a)
  return ids.filter((id) => !fora.has(id))
}
