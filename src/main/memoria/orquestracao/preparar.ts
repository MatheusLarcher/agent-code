/**
 * Monta tudo o que a busca nova precisa a partir da pasta de memórias: fichas, vetores
 * (mesmo cache do ordenador), sentido, catálogo e grafos — e, se pedido, a 1ª passada do
 * bibliotecário (só simulação: muda o tema em memória, não grava nada).
 * Feito uma vez; refeito quando as memórias mudam (no app: a cada passada do bibliotecário).
 */
import { listMemoryFiles } from '../../memoryIndex'
import { embedderFor, memoryVectors, type EmbedFn } from '../../memoryRanker'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { aplicarSugestoes, decidirTemas, lerCatalogoTemas, MODELO_TEMAS, REGRA_GRAVAR_TEMAS, type OpcoesTemas, type SugestaoTema } from './bibliotecarioTemas'
import { montarCatalogo } from './catalogo'
import { CATALOGO_TEMAS, lerFichas, ligacoesDasFichas, type DatasDoBanco } from './fichas'
import { montarGrafos, type LigacaoDeclarada, type OpcoesGrafo } from './grafo'
import { montarSentido } from './sentido'
import type { ContextoBusca } from './busca'

export interface OpcoesPreparo {
  hoje?: number
  cacheDir?: string
  embed?: EmbedFn
  /** Modelo de sentido local (padrão: o do ordenador, MiniLM). Entra na chave do cache de
   *  vetores. Modelos e5 recebem os prefixos que pedem: "passage: " no texto das memórias e
   *  "query: " no pedido e nos gatilhos (que são jeitos de pedir). D58/D60. */
  modelo?: string
  /** Datas que o banco guarda (D42), por caminho. */
  datas?: ReadonlyMap<string, DatasDoBanco>
  ligacoes?: readonly LigacaoDeclarada[]
  grafo?: OpcoesGrafo
  /** Roda a 1ª passada do bibliotecário (simulação) antes de montar a busca. */
  bibliotecario?: OpcoesTemas | false
}

export interface BuscaPreparada {
  ctx: ContextoBusca
  sugestoes: SugestaoTema[]
  /** Sentido usado para achar repetidas (e5 no bibliotecário, P55); sem ele, o de `ctx`. */
  sentidoRepetidas?: ContextoBusca['sentido']
}

export async function prepararBusca(dir: string, o: OpcoesPreparo = {}): Promise<BuscaPreparada> {
  const hoje = o.hoje ?? Date.now()
  const base = embedderFor({ embed: o.embed, model: o.modelo })
  const e5 = /(^|\/)(multilingual-)?e5-/i.test(o.modelo ?? '')
  const comPrefixo = (prefixo: string): EmbedFn => (e5 ? (textos) => base(textos.map((t) => `${prefixo}: ${t}`)) : base)
  const embed = comPrefixo('query')
  const files = listMemoryFiles(dir)
  let fichas = lerFichas(dir, files, hoje, o.datas)
  const vetores = await memoryVectors(dir, files, { cacheDir: o.cacheDir, embed: comPrefixo('passage'), model: o.modelo })
  // Layout novo: um vetor por gatilho (a busca compara o pedido com cada um).
  const comGatilhos = fichas.filter((f) => f.gatilhos.length)
  const todos = comGatilhos.flatMap((f) => f.gatilhos)
  const vg = todos.length ? await embed(todos) : []
  const vetoresGatilhos = new Map<string, number[][]>()
  let k = 0
  for (const f of comGatilhos) vetoresGatilhos.set(f.id, f.gatilhos.map(() => vg[k++] ?? []))
  let sentido = montarSentido(fichas, vetores, embed, vetoresGatilhos)
  let sugestoes: SugestaoTema[] = []
  if (o.bibliotecario) {
    sugestoes = decidirTemas(fichas, sentido, o.bibliotecario)
    fichas = aplicarSugestoes(fichas, sugestoes)
    sentido = montarSentido(fichas, vetores, embed, vetoresGatilhos)
  }
  return {
    ctx: { fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido, [...ligacoesDasFichas(fichas), ...(o.ligacoes ?? [])], o.grafo), hoje },
    sugestoes
  }
}

/** Opções de passada do bibliotecário do app (a simulação usa as mesmas): grava o tema da regra de
 *  certeza (D63) e o que o memorista dá ao rearmonizar (D66). */
export const OPCOES_BIBLIOTECARIO_APP = { gravarTemas: true, gravarTemasIA: true } as const

/**
 * O que o bibliotecário do app usa (e a simulação também, para medir a mesma coisa): temas com o
 * e5, a regra de certeza e o catálogo do usuário (D63/D64); repetidas também no e5 (P55), com
 * corte 0,93 e as travas de `pareceRepetida` (mesmos números, ≥ 40% de palavras em comum).
 */
export async function prepararParaBibliotecario(dir: string, o: { cacheDir: string; pastasGenericas: readonly string[]; hoje?: number }): Promise<BuscaPreparada> {
  let palavrasPorTema: Map<string, string[]> | undefined
  try {
    palavrasPorTema = lerCatalogoTemas(readFileSync(join(dir, CATALOGO_TEMAS), 'utf8'))
  } catch {
    palavrasPorTema = undefined // sem catálogo: só sentido + palavras das próprias memórias
  }
  const [base, temas] = await Promise.all([
    prepararBusca(dir, { cacheDir: join(o.cacheDir, 'vetores'), hoje: o.hoje }),
    prepararBusca(dir, {
      cacheDir: join(o.cacheDir, 'vetores-temas'),
      modelo: MODELO_TEMAS,
      hoje: o.hoje,
      bibliotecario: { ...REGRA_GRAVAR_TEMAS, pastasGenericas: o.pastasGenericas, palavrasPorTema }
    })
  ])
  return { ctx: base.ctx, sugestoes: temas.sugestoes, sentidoRepetidas: temas.ctx.sentido }
}
