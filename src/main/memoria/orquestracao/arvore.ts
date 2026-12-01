/**
 * Árvore de decisão da escolha de memórias (peça 8, P39 — prioridade do usuário em 27/11).
 *
 * Os cortes fixos da busca (piso de sentido 0,40/0,55, corte relativo 0,35/0,75, pesos de tema)
 * foram calibrados num acervo e falharam em outro (§4g, caso do Yann). Aqui a busca só LEVANTA
 * candidatas e mede características de cada uma; quem decide "entra / fica de fora / dúvida" é uma
 * árvore treinada fora do app (scripts/arvore, Python — D7) e exportada como JSON pequeno.
 *
 * Funções puras: o exportador da base de treino, o avaliador e o app usam as mesmas.
 */
import { escolherTema, type ContextoBusca, type EstadoConversa } from './busca'
import type { Nivel } from './fichas'

/** Ordem fixa das características: é o contrato com o treino (CSV e JSON da árvore). */
export const CARACTERISTICAS = [
  'cosTexto', // semelhança do pedido com o texto da memória
  'cosRel', // semelhança contando os gatilhos (a maior)
  'ganhoGatilho', // cosRel − cosTexto
  'razaoTopo', // cosRel ÷ melhor cosRel do pedido
  'gapTopo', // melhor cosRel do pedido − cosRel
  'melhorCosPedido', // o quanto o pedido se parece com ALGUMA memória
  'palavrasNorm', // nota por palavras ÷ a melhor nota por palavras (0 sem palavra em comum)
  'rankSentido', // posição por sentido (1 = melhor)
  'rankPalavras', // posição por palavras (K+1 sem palavra em comum)
  'doTema', // 1 se é do tema da conversa
  'forcaTemaLigado', // força da ligação do tema dela com o da conversa (0 se nenhuma)
  'nivel', // 0 fast · 1 curto · 2 médio · 3 longo · 4 observação
  'importancia', // 1–5
  'idadeDias', // dias desde a última data conhecida (9999 sem data)
  'palavrasPedido' // tamanho do pedido em palavras
] as const
export type Caracteristica = (typeof CARACTERISTICAS)[number]
export type Vetor = Record<Caracteristica, number>

const NIVEL_NUM: Record<Nivel, number> = { fast: 0, curto: 1, medio: 2, longo: 3, observacao: 4 }
const DIA_MS = 86_400_000

export interface Candidata {
  id: string
  f: Vetor
}

/**
 * As candidatas de um pedido (as K melhores por sentido ∪ as K melhores por palavras), com as
 * características de cada uma. Sem corte nenhum: decidir é com a árvore.
 */
export async function candidatasComCaracteristicas(
  pedido: string,
  ctx: ContextoBusca,
  estado: EstadoConversa,
  contexto?: string,
  k = 25
): Promise<{ tema: string | null; candidatas: Candidata[] }> {
  const texto = contexto?.trim() ? `${pedido}\n${contexto.slice(-600)}` : pedido
  const q = await ctx.sentido.consulta(texto)
  const tema = escolherTema(texto, q, ctx, estado)
  estado.tema = tema
  const aposentadas = ctx.grafos.aposentadas()
  const pool = ctx.fichas.filter((f) => !f.sempre && !aposentadas.has(f.id))
  const rel = new Map(pool.map((f) => [f.id, ctx.sentido.relevancia(q, f.id)]))
  const porSentido = [...rel].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const lex = ctx.catalogo.buscarMemorias(texto).filter((l) => rel.has(l.id))
  const maxLex = lex[0]?.nota ?? 0
  const rankLex = new Map(lex.map((l, i) => [l.id, i + 1]))
  const notaLex = new Map(lex.map((l) => [l.id, maxLex > 0 ? l.nota / maxLex : 0]))
  const ids = new Set([...porSentido.slice(0, k).map(([id]) => id), ...lex.slice(0, k).map((l) => l.id)])
  const rankSem = new Map(porSentido.map(([id], i) => [id, i + 1]))
  const melhor = porSentido[0]?.[1] ?? 0
  const ligados = new Map(tema ? ctx.grafos.temasLigados(tema).map((l) => [l.tema, l.forca]) : [])
  const porId = new Map(pool.map((f) => [f.id, f]))
  const palavrasPedido = pedido.split(/\s+/).filter(Boolean).length
  const candidatas: Candidata[] = []
  for (const id of ids) {
    const f = porId.get(id)!
    const cosRel = rel.get(id) ?? 0
    const cosTexto = ctx.sentido.cos(q, ctx.sentido.vetor(id))
    const t = Math.max(f.ultimoUsoEm ?? -Infinity, f.modificadaEm ?? -Infinity, f.criadaEm ?? -Infinity)
    candidatas.push({
      id,
      f: {
        cosTexto,
        cosRel,
        ganhoGatilho: cosRel - cosTexto,
        razaoTopo: melhor > 0 ? cosRel / melhor : 0,
        gapTopo: melhor - cosRel,
        melhorCosPedido: melhor,
        palavrasNorm: notaLex.get(id) ?? 0,
        rankSentido: rankSem.get(id) ?? k + 1,
        rankPalavras: rankLex.get(id) ?? k + 1,
        doTema: tema && f.tema === tema ? 1 : 0,
        forcaTemaLigado: ligados.get(f.tema) ?? 0,
        nivel: NIVEL_NUM[f.nivel],
        importancia: f.importancia,
        idadeDias: Number.isFinite(t) ? Math.max(0, (ctx.hoje - t) / DIA_MS) : 9999,
        palavrasPedido
      }
    })
  }
  candidatas.sort((a, b) => b.f.cosRel - a.f.cosRel || a.id.localeCompare(b.id))
  return { tema, candidatas }
}

/** Nó da árvore exportada pelo treino: folha (`p` = chance de "entra") ou divisão `x <= limiar`. */
export type NoArvore = { p: number; n?: number } | { c: Caracteristica; limiar: number; sim: NoArvore; nao: NoArvore }

export interface ArvoreTreinada {
  versao: 1
  /** Chance mínima para entrar sem perguntar; abaixo de `baixo` fica de fora; entre os dois, dúvida. */
  alto: number
  baixo: number
  raiz: NoArvore
  /** De onde veio (acervos, data, métricas) — só para leitura humana. */
  origem?: Record<string, unknown>
}

/** Chance de a candidata entrar, segundo a árvore. */
export function chance(no: NoArvore, f: Vetor): number {
  let atual = no
  for (let passos = 0; passos < 64; passos++) {
    if ('p' in atual) return atual.p
    atual = (f[atual.c] ?? 0) <= atual.limiar ? atual.sim : atual.nao
  }
  return 0
}

export interface DecisaoArvore {
  entram: string[]
  duvida: string[]
  chances: Record<string, number>
}

/** Aplica a árvore: entra (≥ alto, até `max`), dúvida (entre baixo e alto, para a IA), fora. */
export function decidirComArvore(arvore: ArvoreTreinada, candidatas: readonly Candidata[], max = 8): DecisaoArvore {
  const chances: Record<string, number> = {}
  const ordenadas = candidatas.map((c) => ({ id: c.id, p: chance(arvore.raiz, c.f) })).sort((a, b) => b.p - a.p || a.id.localeCompare(b.id))
  for (const c of ordenadas) chances[c.id] = Number(c.p.toFixed(3))
  return {
    entram: ordenadas.filter((c) => c.p >= arvore.alto).slice(0, max).map((c) => c.id),
    duvida: ordenadas.filter((c) => c.p < arvore.alto && c.p >= arvore.baixo).slice(0, 20).map((c) => c.id),
    chances
  }
}

/** Valida o JSON da árvore na fronteira (vem de arquivo): estrutura e características conhecidas. */
export function lerArvore(raw: unknown): ArvoreTreinada {
  const a = raw as Partial<ArvoreTreinada>
  if (!a || a.versao !== 1 || typeof a.alto !== 'number' || typeof a.baixo !== 'number' || !a.raiz) throw new Error('árvore inválida')
  const conferir = (no: NoArvore, prof: number): void => {
    if (prof > 32) throw new Error('árvore funda demais')
    if ('p' in no) {
      if (typeof no.p !== 'number' || no.p < 0 || no.p > 1) throw new Error('folha inválida')
      return
    }
    if (!(CARACTERISTICAS as readonly string[]).includes(no.c) || typeof no.limiar !== 'number') throw new Error(`divisão inválida: ${String(no.c)}`)
    conferir(no.sim, prof + 1)
    conferir(no.nao, prof + 1)
  }
  conferir(a.raiz, 0)
  return a as ArvoreTreinada
}
