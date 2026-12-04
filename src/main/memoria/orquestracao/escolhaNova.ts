/**
 * Escolha nova de memórias por mensagem (D62, opção "Busca + Sonnet" em Configurações).
 *
 * A busca local (palavras + sentido e5, D60) junta o pedido e o ASSUNTO DA CONVERSA (D61) e
 * separa as 8 melhores candidatas; o Sonnet vê só essas 8 e decide quais mandar — "nenhuma" é o
 * padrão. Medido em 28/11 (scripts/arvore/avaliar-ia-candidatas.ts, prompt v2, top 8): 78,6% nos
 * 81 pedidos conferidos pelo usuário, ~3,7 mil tokens por mensagem (o Sonnet de hoje gasta ~7,7 mil).
 * Qualquer falha (busca não pronta, tempo, IA fora do ar) volta ao Sonnet de sempre (D46).
 */
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { ensureMemoryFileIndex, memoryFileIndex, memoryFileIndexVersion } from '../../memory/memoryFileCache'
import { assembleMemories, redactMemorySecrets } from '../../memoryIndex'
import {
  askHaiku,
  type UsoTokens,
  HAIKU_MEMORY_MAX,
  HAIKU_MEMORY_MAX_CHARS,
  selectMemoriesWithHaiku,
  type HaikuMemoryDeps,
  type HaikuMemorySelection,
  type MemoryQuery
} from '../../memorySelectionHaiku'
import { getCacheInfo } from '../../store'
import { calcularSentido } from '../../memoryRanker'
import type { ContextoBusca } from './busca'
import type { FichaMemoria } from './fichas'
import { prepararBusca } from './preparar'
import { buscaLocal, FORA_DO_TEMA, parecidasNoCtx, type BuscaPronta, type MemoriaParecida } from './buscaPronta'
import { caminhoDaThreadDeBusca, criarHostBusca, type HostBusca } from './buscaHost'
import type { ConfigBusca, OpBusca } from './buscaProtocolo'
import { grafoDoMonitor } from './monitorGrafo'
import type { GrafoMonitor } from '../../../shared/monitorMemorias'

// Sonnet: foi o medido com a instrução v3 (P62/D68); o usuário usa Sonnet em tudo que importa.
export const ESCOLHA_NOVA_MODELO = 'claude-sonnet-5-5'
import { CARACTERISTICAS_ESCOLHA, candidatasComSinais, decidirComModelo, ESCOLHA_NOVA_CANDIDATAS, ESCOLHA_NOVA_SENTIDO, lerModeloEscolha, type DecisaoModelo, type ModeloEscolha } from './escolhaModelo'
import modeloEscolhaRaw from './modeloEscolha.json'
import { arquivoUso, registrarUso, ultimoUsoPorMemoria } from './registroUso'
import { lerCatalogoTemas } from './bibliotecarioTemas'
import { CATALOGO_TEMAS } from './fichas'
import { monitorMemorias } from './monitor'
import { registrarDecisao } from '../../decisoes/registroDecisoes'

/** O tema que cada conversa fixou (por palavra do usuário). Só na memória do processo: some ao reabrir o app. */
const temasDasConversas = new Map<string, string>()
function lembrarTema(convId: string, tema: string): void {
  temasDasConversas.delete(convId)
  temasDasConversas.set(convId, tema)
  if (temasDasConversas.size > 200) temasDasConversas.delete(temasDasConversas.keys().next().value as string)
}

/** Sinais com 5 casas: o registro fica menor e nada que importe se perde. */
function arredondar(f: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v.toFixed(5))]))
}

/** O catálogo de temas do usuário (D64), relido a cada mensagem: arquivo pequeno. */
function catalogoDe(dir: string): Map<string, string[]> | undefined {
  try {
    return lerCatalogoTemas(readFileSync(join(dir, CATALOGO_TEMAS), 'utf8'))
  } catch {
    return undefined
  }
}
export { ESCOLHA_NOVA_CANDIDATAS, ESCOLHA_NOVA_SENTIDO }

// Modelo em OBSERVAÇÃO (P63, usuário 28/11): calcula o que teria decidido e registra; quem decide é o Sonnet.
let modeloEscolha: ModeloEscolha | null = null
try {
  modeloEscolha = lerModeloEscolha(modeloEscolhaRaw)
} catch (e) {
  console.warn(`[memória] modelo de escolha ignorado: ${(e as Error).message}`)
}
const MAX_ESCOLHIDAS = 3
/** A busca + o Haiku não podem segurar a mensagem mais que isto; depois, Sonnet. */
const TEMPO_MAX_MS = 20_000

/**
 * As candidatas do pedido, melhor primeiro: palavras e sentido do pedido (meio a meio) e, havendo
 * conversa, palavras e sentido dela com peso 0,75. Sem as `sempre` (entram por fora) e sem as
 * aposentadas.
 */
export async function ordenarCandidatas(pedido: string, conversa: string, ctx: ContextoBusca, n = ESCOLHA_NOVA_CANDIDATAS): Promise<FichaMemoria[]> {
  return (await candidatasComSinais(pedido, conversa, ctx, n)).map((c) => c.ficha)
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
let pronta: { dir: string; ctx: ContextoBusca } | null = null
/**
 * Tamanho do registro de uso: muda a cada mensagem que mandou memória (o nível depende do uso, P66).
 * Relido no máximo a cada 10 min: o nível é contado em dias, e remontar a busca inteira a cada
 * mensagem (~2,5 s de CPU com mil memórias) fazia a mensagem seguinte esperar por isso.
 */
export const USO_RELIDO_MS = 10 * 60_000
let usoLido: { arquivo: string; em: number; versao: number } | null = null
export function versaoDoUso(agora = Date.now(), arquivoDado?: string): number {
  let arquivo: string
  try {
    arquivo = arquivoDado ?? arquivoUso()
  } catch {
    return 0 // sem a pasta do app (testes): sem registro de uso
  }
  if (usoLido?.arquivo === arquivo && agora - usoLido.em < USO_RELIDO_MS) return usoLido.versao
  let versao = 0
  try {
    versao = statSync(arquivo).size
  } catch {
    versao = 0
  }
  usoLido = { arquivo, em: agora, versao }
  return versao
}

/** O último envio de cada memória, do registro de uso desta máquina (P66). */
function datasDeUso(): Map<string, { ultimoUsoEm: number }> {
  try {
    return ultimoUsoPorMemoria(readFileSync(arquivoUso(), 'utf8'))
  } catch {
    return new Map()
  }
}

const chaveDaBusca = (dir: string): string => `${dir}\0${memoryFileIndexVersion(memoryFileIndex(dir))}\0${versaoDoUso()}`

/** A busca montada AQUI, no processo principal: só sem a thread da busca (testes, scripts). */
export function buscaPreparada(dir: string, preparar = (d: string) => prepararBusca(d, { modelo: ESCOLHA_NOVA_SENTIDO, cacheDir: join(getCacheInfo().localDir, 'vetores-escolha'), datas: datasDeUso() })): Promise<ContextoBusca> {
  const chave = chaveDaBusca(dir)
  if (preparo?.chave !== chave) {
    const t = Date.now()
    const busca = preparar(dir).then((r) => {
      const e = r.tempos
      console.log(`[memória] busca preparada em ${Date.now() - t} ms${e ? ` (leitura ${e.leitura}, vetores ${e.vetores}, gatilhos ${e.gatilhos}, montagem ${e.montagem})` : ''}`)
      return r.ctx
    })
    preparo = { chave, busca }
    busca.then(
      (ctx) => {
        if (preparo?.busca === busca) pronta = { dir, ctx }
      },
      () => {
        if (preparo?.busca === busca) preparo = null
      }
    )
  }
  // Troca atômica (P63): enquanto a nova é montada, a mensagem usa a anterior da mesma pasta — inteira, nunca pela metade.
  return pronta?.dir === dir ? Promise.resolve(pronta.ctx) : preparo.busca
}

// No app, a busca mora numa thread própria (buscaWorker.ts): montar e procurar com mil memórias
// leva 1 a 2 s de CPU e, aqui no processo principal, congelava a janela a cada mensagem.
let host: HostBusca | null | undefined
function hostDaBusca(): HostBusca | null {
  if (host === undefined) {
    const workerPath = caminhoDaThreadDeBusca()
    host = workerPath ? criarHostBusca({ workerPath, embed: calcularSentido }) : null
  }
  return host
}

/** Para a thread da busca (encerramento do app). */
export function pararThreadDaBusca(): void {
  host?.parar()
}

function configDaBusca(dir: string): ConfigBusca {
  return { dir, chave: chaveDaBusca(dir), cacheDir: join(getCacheInfo().localDir, 'vetores-escolha'), arquivoUso: arquivoUso(), modelo: ESCOLHA_NOVA_SENTIDO }
}

function buscaNaThread(h: HostBusca, dir: string): BuscaPronta {
  const pedir = <T>(op: OpBusca, aoPasso?: Parameters<HostBusca['pedir']>[1]): Promise<T> => h.pedir({ ...configDaBusca(dir), ...op }, aoPasso) as Promise<T>
  return {
    descer: (pedido, conversa, modelo, o) =>
      // A thread usa o modelo de escolha dela (o mesmo arquivo); outro modelo só existe em teste.
      modelo === modeloEscolha ? pedir({ op: 'descer', pedido, conversa, temaDaConversa: o.temaDaConversa }, o.aoPasso) : Promise.reject(new Error('modelo de escolha diferente do do app')),
    candidatas: (pedido, conversa, temasIA) => pedir({ op: 'candidatas', pedido, conversa, temasIA: temasIA ? [...temasIA] : null }),
    semContradicao: (ids) => pedir({ op: 'semContradicao', ids: [...ids] })
  }
}

/** A busca para uma mensagem: na thread própria no app; montada aqui sem ela. */
async function buscaPara(dir: string, preparar?: (dir: string) => Promise<ContextoBusca>): Promise<BuscaPronta> {
  if (preparar) return buscaLocal(await preparar(dir))
  const h = hostDaBusca()
  return h ? buscaNaThread(h, dir) : buscaLocal(await buscaPreparada(dir))
}

/** Deixa a busca pronta antes da 1ª mensagem (baixa/carrega o modelo de sentido em segundo plano). Nunca lança. */
export function aquecerBusca(dir: string): void {
  const h = hostDaBusca()
  if (h) h.pedir({ ...configDaBusca(dir), op: 'aquecer' }).catch(() => undefined)
  else buscaPreparada(dir).catch(() => undefined)
}

/** As `n` memórias de sentido mais perto do texto. */
export async function memoriasParecidas(dir: string, texto: string, n: number): Promise<MemoriaParecida[]> {
  const h = hostDaBusca()
  if (h) return (await h.pedir({ ...configDaBusca(dir), op: 'parecidas', texto, n })) as MemoriaParecida[]
  return parecidasNoCtx(await buscaPreparada(dir), texto, n)
}

/** O grafo do Monitor de memórias (o desenho do ForceAtlas2 também pesa: fica na thread). */
export async function grafoDoMonitorPara(dir: string): Promise<GrafoMonitor> {
  const h = hostDaBusca()
  if (h) return (await h.pedir({ ...configDaBusca(dir), op: 'grafoMonitor' })) as GrafoMonitor
  return grafoDoMonitor(await buscaPreparada(dir))
}

export interface DepsEscolhaNova extends HaikuMemoryDeps {
  /** Injetáveis para o teste. */
  preparar?: (dir: string) => Promise<ContextoBusca>
  sonnet?: typeof selectMemoriesWithHaiku
  log?: (linha: string) => void
  /** Onde vai o registro de uso (P42); ausente = arquivo local da máquina. */
  registrar?: (linha: Record<string, unknown>) => void
  modelo?: ModeloEscolha | null
  /** Conversa da mensagem (a conversa mostra a busca simplificada embaixo dela). */
  /** A mensagem do usuário que originou a escolha (registro de decisões). */
  turnoId?: string
  convId?: string
  /** A árvore decide quando tem certeza (padrão: ARVORE_DECIDE). false = só observa (teste). */
  arvoreDecide?: boolean
}

/**
 * A árvore em degraus DECIDE quando tem certeza (chance ≥ 0,8 num degrau); a IA só entra quando
 * nada foi forte (D77, usuário 29/11). Medido nos 81 pedidos: IA em 26/81, omissões 4/45 (antes 5),
 * sem injeção certo 26/36 (antes 29). Para voltar a só observar, `false` aqui — sem opção na tela
 * (a busca é a seleção única, sem escolha em Configurações).
 */
export const ARVORE_DECIDE = true

export { FORA_DO_TEMA }

/** Busca + Sonnet (só as 8 candidatas); sem decisão, o Sonnet de sempre (lendo tudo). Mesmo contrato de `selectMemoriesWithHaiku`. */
/** Marcas de anexo (`{{midia:N}}`, `[Anexo: …]`) não são palavras do pedido: "midia" puxava um projeto de cliente (01/12). */
export function semMarcasDeAnexo(texto: string): string {
  return texto.replace(/\{\{midia:\d+\}\}/gi, ' ').replace(/\[Anexo:[^\]]*\]/gi, ' ')
}

export async function selectMemoriesWithBuscaNova(dir: string, queryText: string, deps: DepsEscolhaNova = {}): Promise<HaikuMemorySelection | null> {
  const log = deps.log ?? ((l: string) => console.log(`[memória] ${l}`))
  // Índice montado pelo worker: a leitura do acervo não trava a tela.
  await ensureMemoryFileIndex(dir)
  const decidido = await decidir(dir, queryText, deps).catch((e: unknown) => {
    log(`busca nova falhou (${(e as Error)?.message ?? e}); volta ao Sonnet`)
    return null
  })
  if (decidido) return decidido
  return (deps.sonnet ?? selectMemoriesWithHaiku)(dir, queryText, deps)
}

async function decidir(dir: string, queryText: string, deps: DepsEscolhaNova): Promise<HaikuMemorySelection | null> {
  const pedido = semMarcasDeAnexo(String(queryText ?? '')).slice(0, 8_000).trim()
  if (!pedido) return { block: '', relPaths: [], entries: [] }
  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const tempo = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      abort.abort()
      resolve(null)
    }, deps.timeoutMs ?? TEMPO_MAX_MS)
  })
  let mon: string | null = null
  let fechou = false
  try {
    const trabalho = (async (): Promise<HaikuMemorySelection | null> => {
      const busca = await buscaPara(dir, deps.preparar)
      let conversa = ''
      try {
        conversa = semMarcasDeAnexo(deps.conversation?.(2_500) ?? '')
      } catch {
        conversa = ''
      }
      const inicio = Date.now()
      const id = monitorMemorias.iniciar(pedido, deps.subject === 'subagent' ? 'subagente' : 'mensagem', conversa.trim() !== '', deps.convId)
      mon = id
      const modelo = deps.modelo === undefined ? modeloEscolha : deps.modelo
      // Árvore em degraus (D72/D77): com certeza, ela decide e a IA nem é chamada.
      // Onde a IA procura quando precisa: os temas da árvore + regras gerais (D78); null = acervo todo.
      let temasIA: string[] | null = null
      if (modelo) {
        try {
          const temaDaConversa = deps.convId ? temasDasConversas.get(deps.convId) ?? null : null
          const d = await busca.descer(pedido, conversa, modelo, { palavrasPorTema: catalogoDe(dir), temaDaConversa, aoPasso: (p) => monitorMemorias.passo(id, p) })
          // A conversa fixa o tema quando o usuário o disse (palavra de tema na mensagem); segue com ele.
          if (deps.convId && d.temaDaMensagem && d.tema) lembrarTema(deps.convId, d.tema)
          else if (deps.convId && d.soltouTemaDaConversa) temasDasConversas.delete(deps.convId)
          monitorMemorias.atualizar(id, { arvore: { tema: d.tema, temaPor: d.temaPor, parouEm: d.parouEm, injetar: d.injetar, duvida: d.duvida, precisaIA: d.precisaIA, msTotal: d.msTotal } })
          temasIA = d.temasIA
          if (!d.precisaIA && d.injetar.length && (deps.arvoreDecide ?? ARVORE_DECIDE)) {
            const escolha = await busca.semContradicao(d.injetar)
            monitorMemorias.atualizar(id, { enviadas: escolha, estado: 'pronto', msTotal: Date.now() - inicio })
            fechou = true
            try {
              ;(deps.registrar ?? registrarUso)({
                em: new Date().toISOString(),
                sujeito: deps.subject ?? 'user',
                decidiu: 'arvore',
                palavrasPedido: pedido.split(/\s+/).filter(Boolean).length,
                temConversa: conversa.trim() !== '',
                tema: d.tema,
                parouEm: d.parouEm,
                enviadas: escolha,
                msTotal: Date.now() - inicio
              })
            } catch {
              // registro nunca derruba a escolha
            }
            registrarDecisao({
              tipo: 'memoria.escolha', convId: deps.convId, turnoId: deps.turnoId, modelo: `modeloEscolha ${modelo.versao}`,
              dados: {
                caminho: 'arvore', sujeito: deps.subject ?? 'user', palavrasPedido: pedido.split(/\s+/).filter(Boolean).length, temConversa: conversa.trim() !== '',
                tema: d.tema, temaPor: d.temaPor, parouEm: d.parouEm, enviadas: escolha,
                candidatas: d.sinais.map((c) => ({ id: c.id, chance: c.chance, sinais: arredondar(c.f) })), ms: Date.now() - inicio
              }
            })
            deps.log?.(`árvore decidiu: ${escolha.length} memória(s) no degrau ${d.parouEm}`)
            return assembleMemories(dir, escolha, HAIKU_MEMORY_MAX, HAIKU_MEMORY_MAX_CHARS)
          }
        } catch {
          // a árvore falhou: decide a IA, como antes
        }
      }
      // A IA segue a árvore: o tema (e o 2º, se a votação foi apertada) + regras gerais, mais as
      // FORA_DO_TEMA melhores de outros assuntos como rede de segurança (D84: só o tema perdia a memória
      // certa em 4 de 8 casos em que a IA decide — o tema costuma estar errado justamente nesses).
      // Sem tema (ou a árvore falhou), o acervo todo, como antes (buscaPronta.ts).
      const comSinais = await busca.candidatas(pedido, conversa, temasIA)
      const candidatas = comSinais.map((c) => c.ficha)
      if (!candidatas.length) {
        monitorMemorias.atualizar(id, { estado: 'pronto', enviadas: [], msTotal: Date.now() - inicio })
        fechou = true
        return { block: '', relPaths: [], entries: [] }
      }
      let observado: DecisaoModelo | null = null
      try {
        observado = modelo ? decidirComModelo(modelo, comSinais) : null
      } catch {
        observado = null // observação nunca derruba a escolha
      }
      const msBusca = Date.now() - inicio
      const run = deps.query ?? (query as MemoryQuery)
      const inicioIA = Date.now()
      const modeloIA = deps.model?.trim() || ESCOLHA_NOVA_MODELO
      const usoIA: UsoTokens = {}
      const texto = await askHaiku(montarPergunta(pedido, conversa, candidatas), run, abort, deps.env, modeloIA, 'Responda só com o JSON pedido.', usoIA)
      const lida = texto === null ? null : lerResposta(texto, new Set(candidatas.map((c) => c.id)))
      const escolha = lida ? await busca.semContradicao(lida) : null
      monitorMemorias.atualizar(id, {
        ia: { modelo: modeloIA, candidatas: candidatas.map((c) => c.id), escolhidas: lida, ms: Date.now() - inicioIA },
        enviadas: escolha,
        estado: 'pronto',
        msTotal: Date.now() - inicio
      })
      fechou = true
      const registrar = deps.registrar ?? registrarUso
      try {
        // Sem o texto do pedido nem da conversa: só ids, números e decisões.
        registrar({
          em: new Date().toISOString(),
          sujeito: deps.subject ?? 'user',
          palavrasPedido: pedido.split(/\s+/).filter(Boolean).length,
          temConversa: conversa.trim() !== '',
          candidatas: candidatas.map((c) => c.id),
          // Exemplo para o modelo destilado (CHECKLIST 2): os sinais de cada candidata, só números
          // (mesma ordem de CARACTERISTICAS_ESCOLHA), e o que a IA escolheu (`sonnet`).
          sinais: comSinais.map((c) => [c.ficha.id, ...CARACTERISTICAS_ESCOLHA.map((k) => Number(c.f[k].toFixed(5)))]),
          decidiu: 'ia',
          tokensIA: usoIA.tokens ?? null,
          sonnet: lida,
          enviadas: escolha,
          tiradasPorContradicao: lida && escolha ? lida.filter((id) => !escolha.includes(id)) : [],
          modelo: observado && modelo ? { versao: modelo.versao, decisao: observado.tipo, ids: observado.ids, chances: observado.chances } : null,
          msBusca,
          msTotal: Date.now() - inicio
        })
      } catch {
        // registro nunca derruba a escolha
      }
      registrarDecisao({
        tipo: 'memoria.escolha', convId: deps.convId, turnoId: deps.turnoId, ...(modelo ? { modelo: `modeloEscolha ${modelo.versao}` } : {}),
        dados: {
          caminho: 'ia', sujeito: deps.subject ?? 'user', palavrasPedido: pedido.split(/\s+/).filter(Boolean).length, temConversa: conversa.trim() !== '',
          temasIA, enviadas: escolha, tiradasPorContradicao: lida && escolha ? lida.filter((x) => !escolha.includes(x)) : [],
          ia: { modelo: modeloIA, escolhidas: lida, tokens: usoIA.tokens ?? null, tokensDetalhe: usoIA.detalhe ?? null, ms: Date.now() - inicioIA },
          modeloObservado: observado ? { decisao: observado.tipo, ids: observado.ids } : null,
          candidatas: comSinais.map((c) => ({ id: c.ficha.id, chance: observado?.chances[c.ficha.id] ?? null, sinais: arredondar(c.f as Record<string, number>) })),
          ms: Date.now() - inicio
        }
      })
      if (!escolha) return null
      deps.log?.(`busca nova: ${escolha.length} de ${candidatas.length} candidatas${observado ? ` · modelo teria: ${observado.tipo}` : ''}`)
      return assembleMemories(dir, escolha, HAIKU_MEMORY_MAX, HAIKU_MEMORY_MAX_CHARS)
    })()
    trabalho.catch((e: unknown) => {
      if (mon) monitorMemorias.atualizar(mon, { estado: 'erro', erro: (e as Error)?.message ?? String(e) })
    })
    const r = await Promise.race([trabalho, tempo])
    if (r === null && mon && !fechou) monitorMemorias.atualizar(mon, { estado: 'erro', erro: 'sem decisão a tempo: volta ao seletor antigo' })
    return r
  } finally {
    clearTimeout(timer)
    if (!abort.signal.aborted) abort.abort()
  }
}
