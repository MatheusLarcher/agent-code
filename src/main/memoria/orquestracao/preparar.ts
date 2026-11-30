/**
 * Monta tudo o que a busca nova precisa a partir da pasta de memórias: fichas, vetores
 * (mesmo cache do ordenador), sentido, catálogo e grafos — e, se pedido, a 1ª passada do
 * bibliotecário (só simulação: muda o tema em memória, não grava nada).
 * Feito uma vez; refeito quando as memórias mudam (no app: a cada passada do bibliotecário).
 */
import { listMemoryFiles } from '../../memoryIndex'
import { embedderFor, memoryVectors, type EmbedFn } from '../../memoryRanker'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
  /** Com `bibliotecario`: o contexto ANTES de aplicar as sugestões de tema (o que está gravado). */
  antes?: ContextoBusca
  sugestoes: SugestaoTema[]
  /** Sentido usado para achar repetidas (e5 no bibliotecário, P55); sem ele, o de `ctx`. */
  sentidoRepetidas?: ContextoBusca['sentido']
  /** Milissegundos de cada etapa (diagnóstico no log do app). */
  tempos?: { leitura: number; vetores: number; gatilhos: number; montagem: number }
}

// Vetor de cada gatilho já calculado, por modelo, na memória e em disco (`cacheDir`). Sem o disco, cada
// abertura do app recalculava os ~400 gatilhos: 38,7 s dentro do app (29/11), e o Monitor e a 1ª
// mensagem esperavam. Só para o modelo padrão — embed injetado (testes) não entra.
const gatilhosCalculados = new Map<string, number[]>()
const arquivosLidos = new Set<string>()
export async function vetoresDeGatilhos(textos: string[], embed: EmbedFn, modelo: string | null, cacheDir?: string): Promise<number[][]> {
  if (modelo === null) return textos.length ? embed(textos) : []
  const chave = (t: string): string => `${modelo}\0${t}`
  const arquivo = cacheDir ? join(cacheDir, `gatilhos-${(modelo || 'padrao').replace(/[^a-zA-Z0-9._-]+/g, '_')}.json`) : null
  if (arquivo && !arquivosLidos.has(arquivo)) {
    arquivosLidos.add(arquivo)
    try {
      for (const [t, v] of Object.entries(JSON.parse(readFileSync(arquivo, 'utf8')) as Record<string, number[]>)) gatilhosCalculados.set(chave(t), v)
    } catch {
      // sem arquivo ainda (ou corrompido): calcula e grava abaixo
    }
  }
  const faltam = [...new Set(textos.filter((t) => !gatilhosCalculados.has(chave(t))))]
  if (faltam.length) {
    ;(await embed(faltam)).forEach((v, i) => gatilhosCalculados.set(chave(faltam[i]), v))
    if (arquivo) {
      try {
        const doModelo = Object.fromEntries([...new Set(textos)].map((t) => [t, gatilhosCalculados.get(chave(t))]))
        mkdirSync(dirname(arquivo), { recursive: true })
        writeFileSync(`${arquivo}.tmp`, JSON.stringify(doModelo))
        renameSync(`${arquivo}.tmp`, arquivo) // troca de uma vez: quem lê nunca vê o arquivo pela metade
      } catch {
        // disco cheio ou sem permissão: segue só com a memória do processo
      }
    }
  }
  return textos.map((t) => gatilhosCalculados.get(chave(t)) ?? [])
}

export async function prepararBusca(dir: string, o: OpcoesPreparo = {}): Promise<BuscaPreparada> {
  const hoje = o.hoje ?? Date.now()
  const base = embedderFor({ embed: o.embed, model: o.modelo })
  const e5 = /(^|\/)(multilingual-)?e5-/i.test(o.modelo ?? '')
  const comPrefixo = (prefixo: string): EmbedFn => (e5 ? (textos) => base(textos.map((t) => `${prefixo}: ${t}`)) : base)
  const embed = comPrefixo('query')
  const t0 = performance.now()
  const marca = (): number => Math.round(performance.now() - t0)
  const files = listMemoryFiles(dir)
  let fichas = lerFichas(dir, files, hoje, o.datas)
  const tLeitura = marca()
  const vetores = await memoryVectors(dir, files, { cacheDir: o.cacheDir, embed: comPrefixo('passage'), model: o.modelo })
  // Layout novo: um vetor por gatilho (a busca compara o pedido com cada um).
  const tVetores = marca()
  const comGatilhos = fichas.filter((f) => f.gatilhos.length)
  const todos = comGatilhos.flatMap((f) => f.gatilhos)
  const vg = await vetoresDeGatilhos(todos, embed, o.embed ? null : o.modelo ?? '', o.cacheDir)
  const tGatilhos = marca()
  const vetoresGatilhos = new Map<string, number[][]>()
  let k = 0
  for (const f of comGatilhos) vetoresGatilhos.set(f.id, f.gatilhos.map(() => vg[k++] ?? []))
  let sentido = montarSentido(fichas, vetores, embed, vetoresGatilhos)
  const montar = (): ContextoBusca => ({ fichas, catalogo: montarCatalogo(fichas), sentido, grafos: montarGrafos(fichas, sentido, [...ligacoesDasFichas(fichas), ...(o.ligacoes ?? [])], o.grafo), hoje })
  let sugestoes: SugestaoTema[] = []
  let antes: ContextoBusca | undefined
  if (o.bibliotecario) {
    antes = montar()
    sugestoes = decidirTemas(fichas, sentido, o.bibliotecario)
    fichas = aplicarSugestoes(fichas, sugestoes)
    sentido = montarSentido(fichas, vetores, embed, vetoresGatilhos)
  }
  const ctx = montar()
  return { ctx, sugestoes, ...(antes ? { antes } : {}), tempos: { leitura: tLeitura, vetores: tVetores - tLeitura, gatilhos: tGatilhos - tVetores, montagem: marca() - tGatilhos } }
}

/** Opções de passada do bibliotecário do app (a simulação usa as mesmas): grava o tema da regra de
 *  certeza (D63) e o que o memorista dá ao rearmonizar (D66). */
export const OPCOES_BIBLIOTECARIO_APP = { gravarTemas: true, gravarTemasIA: true } as const

/** Corte da ligação `parecida` no e5: o mesmo ponto que o 0,55 do MiniLM (17% dos pares nas
 *  memórias reais, 29/11). Os cosenos do e5 são bem mais altos para qualquer par. */
export const CORTE_PARECIDA_E5 = 0.875

/**
 * O que o bibliotecário do app usa (e a simulação também, para medir a mesma coisa): tudo no e5 —
 * um modelo de sentido só na RAM (P55/P63; o MiniLM saiu). Temas com a regra de certeza e o
 * catálogo do usuário (D63/D64); repetidas com corte 0,93 e as travas de `pareceRepetida`.
 */
export async function prepararParaBibliotecario(dir: string, o: { cacheDir: string; pastasGenericas: readonly string[]; hoje?: number }): Promise<BuscaPreparada> {
  let palavrasPorTema: Map<string, string[]> | undefined
  try {
    palavrasPorTema = lerCatalogoTemas(readFileSync(join(dir, CATALOGO_TEMAS), 'utf8'))
  } catch {
    palavrasPorTema = undefined // sem catálogo: só sentido + palavras das próprias memórias
  }
  const r = await prepararBusca(dir, {
    cacheDir: join(o.cacheDir, 'vetores-temas'),
    modelo: MODELO_TEMAS,
    hoje: o.hoje,
    grafo: { corteParecida: CORTE_PARECIDA_E5 },
    bibliotecario: { ...REGRA_GRAVAR_TEMAS, pastasGenericas: o.pastasGenericas, palavrasPorTema }
  })
  const ctx = r.antes ?? r.ctx
  return { ctx, sugestoes: r.sugestoes, sentidoRepetidas: ctx.sentido }
}
