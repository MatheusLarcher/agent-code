/**
 * Escolha nova de memórias por mensagem (D62, opção "Busca + Sonnet" em Configurações).
 *
 * A busca local (palavras + sentido e5, D60) junta o pedido e o ASSUNTO DA CONVERSA (D61) e
 * separa as 8 melhores candidatas; o Haiku vê só essas 8 e decide quais mandar — "nenhuma" é o
 * padrão. Medido em 28/11 (scripts/arvore/avaliar-ia-candidatas.ts, prompt v2, top 8): 78,6% nos
 * 81 pedidos conferidos pelo Erick, ~3,7 mil tokens por mensagem (o Sonnet de hoje gasta ~7,7 mil).
 * Qualquer falha (busca não pronta, tempo, IA fora do ar) volta ao Sonnet de sempre (D46).
 */
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { memoryFileIndex, memoryFileIndexVersion } from '../../memory/memoryFileCache'
import { assembleMemories, redactMemorySecrets } from '../../memoryIndex'
import {
  askHaiku,
  HAIKU_MEMORY_MAX,
  HAIKU_MEMORY_MAX_CHARS,
  selectMemoriesWithHaiku,
  type HaikuMemoryDeps,
  type HaikuMemorySelection,
  type MemoryQuery
} from '../../memorySelectionHaiku'
import { getCacheInfo } from '../../store'
import type { ContextoBusca } from './busca'
import type { FichaMemoria } from './fichas'
import { prepararBusca } from './preparar'

// Sonnet: foi o medido com a instrução v3 (P62/D68); o Erick usa Sonnet em tudo que importa.
export const ESCOLHA_NOVA_MODELO = 'claude-sonnet-5-5'
/** Modelo de sentido medido (D58/D60): o e5 achou mais que o MiniLM do ordenador. */
export const ESCOLHA_NOVA_SENTIDO = 'Xenova/multilingual-e5-small'
export const ESCOLHA_NOVA_CANDIDATAS = 8
const MAX_ESCOLHIDAS = 3
const RRF_K = 10
/** Peso do assunto da conversa contra o pedido sozinho (calibrar-conversa, 28/11). */
const PESO_CONVERSA = 0.75
/** A busca + o Haiku não podem segurar a mensagem mais que isto; depois, Sonnet. */
const TEMPO_MAX_MS = 20_000

const inv = (r: number | undefined): number => (r ? 1 / (RRF_K + r) : 0)

/** Posição (1 = melhor) de cada id, maior nota primeiro. */
function posicoes(itens: ReadonlyArray<[string, number]>): Map<string, number> {
  return new Map([...itens].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id], i) => [id, i + 1]))
}

/**
 * As candidatas do pedido, melhor primeiro: palavras e sentido do pedido (meio a meio) e, havendo
 * conversa, palavras e sentido dela com peso 0,75. Sem as `sempre` (entram por fora) e sem as
 * aposentadas.
 */
export async function ordenarCandidatas(pedido: string, conversa: string, ctx: ContextoBusca, n = ESCOLHA_NOVA_CANDIDATAS): Promise<FichaMemoria[]> {
  const aposentadas = ctx.grafos.aposentadas()
  const pool = ctx.fichas.filter((f) => !f.sempre && !aposentadas.has(f.id))
  const ids = new Set(pool.map((f) => f.id))
  const sinais = async (texto: string): Promise<{ sem: Map<string, number>; lex: Map<string, number> }> => {
    const q = await ctx.sentido.consulta(texto)
    const lex = ctx.catalogo.buscarMemorias(texto).filter((l) => ids.has(l.id))
    return { sem: posicoes(pool.map((f) => [f.id, ctx.sentido.relevancia(q, f.id)])), lex: new Map(lex.map((l, i) => [l.id, i + 1])) }
  }
  const p = await sinais(pedido)
  const c = conversa.trim() ? await sinais(conversa) : null
  const peso = c ? PESO_CONVERSA : 0
  const nota = (id: string): number =>
    (1 - peso) * (0.5 * inv(p.sem.get(id)) + 0.5 * inv(p.lex.get(id))) + (c ? peso * (0.5 * inv(c.sem.get(id)) + 0.5 * inv(c.lex.get(id))) : 0)
  return pool
    .map((f) => ({ f, v: nota(f.id) }))
    .sort((a, b) => b.v - a.v || a.f.id.localeCompare(b.f.id))
    .slice(0, n)
    .map((x) => x.f)
}

/** O que o Haiku vê de cada candidata: caminho, tema, resumo e até 4 gatilhos. */
export function fichaParaIA(f: FichaMemoria): string {
  const resumo = (f.gancho || f.titulo).replace(/\s+/g, ' ').trim()
  const gat = f.gatilhos.slice(0, 4).join(' / ')
  return redactMemorySecrets(`[${f.id}] tema ${f.tema || '-'} — ${resumo}${gat ? ` (quando: ${gat})` : ''}`).slice(0, 420)
}

// Prompt v3 de avaliar-ia-candidatas.ts, sem mudar uma vírgula: foi o medido (D68, P62).
const INSTRUCAO = `Você decide quais memórias salvas devem acompanhar a próxima mensagem do usuário.
NENHUMA quando a mensagem é conversa solta (ok, valeu, continua, bom dia), pergunta geral, ou de um assunto que nenhuma memória cobre.
INCLUA a memória quando a mensagem (ou o trabalho em andamento na conversa) é sobre o assunto dela E ela traz uma regra, definição, número, decisão ou preferência desse assunto — mesmo que o assistente conseguisse responder sem ela. Ex.: o pedido mexe nos dados de um projeto e há uma memória dizendo como esses dados devem ser contados.
O pedido pode ser curto e continuar um trabalho em andamento: use o ASSUNTO da conversa para julgar.
Entre memórias parecidas, prefira a mais específica para o pedido. No máximo 3.
Responda SOMENTE com JSON, sem explicação: {"usar": []} ou {"usar": ["<id>", ...]}`

export function montarPergunta(pedido: string, conversa: string, candidatas: readonly FichaMemoria[]): string {
  return `${INSTRUCAO}\n\n# CONVERSA ANTES (mais recente por último)\n${conversa.slice(-1500) || '(início da conversa)'}\n\n# MENSAGEM AGORA\n${pedido}\n\n# MEMÓRIAS CANDIDATAS\n${candidatas.map(fichaParaIA).join('\n')}`
}

/** Os ids escolhidos, só entre as candidatas; `null` = resposta sem o JSON pedido (não decidiu). */
export function lerResposta(texto: string, permitidas: ReadonlySet<string>): string[] | null {
  try {
    const j = JSON.parse(/\{[\s\S]*\}/.exec(texto)?.[0] ?? '') as { usar?: unknown }
    if (!Array.isArray(j.usar)) return null
    return [...new Set(j.usar.filter((x): x is string => typeof x === 'string' && permitidas.has(x)))].slice(0, MAX_ESCOLHIDAS)
  } catch {
    return null
  }
}

// Busca preparada por pasta, refeita quando o conteúdo das memórias muda. Preparar (vetores e5)
// leva segundos na 1ª vez: corre em segundo plano e a mensagem não espera por ela além do teto.
let preparo: { chave: string; busca: Promise<ContextoBusca> } | null = null
function buscaPreparada(dir: string): Promise<ContextoBusca> {
  const chave = `${dir}\0${memoryFileIndexVersion(memoryFileIndex(dir))}`
  if (preparo?.chave !== chave) {
    // Fora da pasta de memórias: os vetores são cache desta máquina.
    const cacheDir = join(getCacheInfo().localDir, 'vetores-escolha')
    const busca = prepararBusca(dir, { modelo: ESCOLHA_NOVA_SENTIDO, cacheDir }).then((r) => r.ctx)
    busca.catch(() => {
      if (preparo?.busca === busca) preparo = null
    })
    preparo = { chave, busca }
  }
  return preparo.busca
}

export interface DepsEscolhaNova extends HaikuMemoryDeps {
  /** Injetáveis para o teste. */
  preparar?: (dir: string) => Promise<ContextoBusca>
  sonnet?: typeof selectMemoriesWithHaiku
  log?: (linha: string) => void
}

/** Busca + Sonnet (só as 8 candidatas); sem decisão, o Sonnet de sempre (lendo tudo). Mesmo contrato de `selectMemoriesWithHaiku`. */
export async function selectMemoriesWithBuscaNova(dir: string, queryText: string, deps: DepsEscolhaNova = {}): Promise<HaikuMemorySelection | null> {
  const log = deps.log ?? ((l: string) => console.log(`[memória] ${l}`))
  const decidido = await decidir(dir, queryText, deps).catch((e: unknown) => {
    log(`busca nova falhou (${(e as Error)?.message ?? e}); volta ao Sonnet`)
    return null
  })
  if (decidido) return decidido
  return (deps.sonnet ?? selectMemoriesWithHaiku)(dir, queryText, deps)
}

async function decidir(dir: string, queryText: string, deps: DepsEscolhaNova): Promise<HaikuMemorySelection | null> {
  const pedido = String(queryText ?? '').slice(0, 8_000).trim()
  if (!pedido) return { block: '', relPaths: [], entries: [] }
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const tempo = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abort.abort()
      resolve(null)
    }, deps.timeoutMs ?? TEMPO_MAX_MS)
  })
  try {
    const trabalho = (async (): Promise<HaikuMemorySelection | null> => {
      const ctx = await (deps.preparar ?? buscaPreparada)(dir)
      let conversa = ''
      try {
        conversa = deps.conversation?.(2_500) ?? ''
      } catch {
        conversa = ''
      }
      const candidatas = await ordenarCandidatas(pedido, conversa, ctx)
      if (!candidatas.length) return { block: '', relPaths: [], entries: [] }
      const run = deps.query ?? (query as MemoryQuery)
      const texto = await askHaiku(montarPergunta(pedido, conversa, candidatas), run, abort, deps.env, deps.model?.trim() || ESCOLHA_NOVA_MODELO, 'Responda só com o JSON pedido.')
      if (texto === null) return null
      const escolha = lerResposta(texto, new Set(candidatas.map((c) => c.id)))
      if (!escolha) return null
      deps.log?.(`busca nova: ${escolha.length} de ${candidatas.length} candidatas`)
      return assembleMemories(dir, escolha, HAIKU_MEMORY_MAX, HAIKU_MEMORY_MAX_CHARS)
    })()
    trabalho.catch(() => undefined)
    return await Promise.race([trabalho, tempo])
  } finally {
    clearTimeout(timer)
    if (!abort.signal.aborted) abort.abort()
  }
}
