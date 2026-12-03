/**
 * Recuperação hierárquica por nível (D70, etapas 1–3): o algoritmo primeiro, a IA só no que sobrar.
 *
 *   1. Palavras-chave da mensagem (bibliotecário): entidades (nomes próprios, códigos, números),
 *      catálogo de temas e termos das memórias, pesadas pela raridade no acervo. Mensagem sem
 *      nenhuma → as da conversa.
 *   2. Tema: o mais comum entre as 5 primeiras da busca (89% nos 81 pedidos); uma ENTIDADE da
 *      mensagem que aponte um tema com vitória clara manda nele.
 *   3. Descida em degraus dentro do tema: observações+fast → curto → médio → longo. Em cada
 *      degrau o modelo de escolha dá a chance de cada candidata; ≥ `alto` injeta e PARA; entre
 *      `baixo` e `alto` guarda como dúvida e desce. Depois, as regras gerais (tema `geral`).
 *   Sem nada forte, decide a IA (D69: o algoritmo não decide "sem injeção" sozinho).
 *
 * Cada passo vai para `passos` com o tempo desde o início: é o que o Monitor de memórias mostra.
 * Funções puras sobre o contexto da busca: o app, os testes e os scripts usam as mesmas.
 */
import type { ContextoBusca } from './busca'
import { normalizarTermo } from './catalogo'
import { candidatasComSinais, chance, semContradicao, type ModeloEscolha } from './escolhaModelo'
import { TEMA_GERAL, type FichaMemoria, type Nivel } from './fichas'

export type Degrau = 'observacao-fast' | 'curto' | 'medio' | 'longo' | 'geral'
export const DEGRAUS: ReadonlyArray<{ degrau: Degrau; niveis: readonly Nivel[] }> = [
  { degrau: 'observacao-fast', niveis: ['observacao', 'fast'] },
  { degrau: 'curto', niveis: ['curto'] },
  { degrau: 'medio', niveis: ['medio'] },
  { degrau: 'longo', niveis: ['longo'] }
]

export interface PalavraChave {
  palavra: string
  origem: 'entidade' | 'catalogo' | 'termo'
  /** Raridade no acervo (log N/df): palavra rara pesa mais. */
  peso: number
  /** De onde saiu: a mensagem ou, sem nenhuma nela, a conversa. */
  fonte: 'mensagem' | 'conversa'
  /** Memórias que contêm a palavra (até 15): o Monitor acende essas no grafo. */
  memorias?: string[]
}

export interface Passo {
  etapa: 'palavras-chave' | 'tema' | 'degrau' | 'decisao'
  /** Milissegundos desde o início da descida. */
  ms: number
  dados: Record<string, unknown>
}

export interface ResultadoDescida {
  palavrasChave: PalavraChave[]
  tema: string | null
  temaPor: 'palavras-chave' | 'conversa' | 'busca' | 'nenhum'
  /** O tema veio de palavra escrita NA MENSAGEM (só esse fica guardado para a conversa, D32). */
  temaDaMensagem: boolean
  /** O tema que a conversa tinha guardado foi solto: nenhuma das candidatas da busca é dele. */
  soltouTemaDaConversa: boolean
  /** Degrau em que o algoritmo achou algo forte e parou; null = não parou (decide a IA). */
  parouEm: Degrau | null
  /** Decididas pelo algoritmo, com certeza (≥ alto). */
  injetar: string[]
  /** Ficaram na dúvida: a IA decide entre elas (ou "sem injeção"). */
  duvida: string[]
  /** true = precisa da IA para fechar. */
  precisaIA: boolean
  /**
   * Onde a IA pode procurar quando precisa decidir: o tema (e o 2º, se a votação foi apertada),
   * mais as regras gerais entram sempre. null = sem tema: acervo todo.
   */
  temasIA: string[] | null
  passos: Passo[]
  msTotal: number
  /** As candidatas da busca com os sinais e a chance: vão para o registro de decisões. */
  sinais: Array<{ id: string; chance: number; f: Record<string, number> }>
}

export interface OpcoesDescida {
  /** O tema que a CONVERSA fixou numa mensagem anterior por palavra do usuário (D32: a conversa emenda no
   *  tema). Vale enquanto a mensagem não trouxer palavra de outro tema; a votação não o derruba. */
  temaDaConversa?: string | null
  /** Catálogo do usuário (tema → palavras), já normalizado (lerCatalogoTemas). */
  palavrasPorTema?: ReadonlyMap<string, readonly string[]>
  /** Candidatas olhadas por degrau (padrão 3). */
  porDegrau?: number
  /** Candidatas da busca no acervo todo que a descida percorre (padrão 20). */
  candidatas?: number
  /** Máximo de memórias injetadas (padrão 3). */
  max?: number
  agora?: () => number
  /** 2º tema entra para a IA quando os votos dele chegam a esta fração dos do 1º (padrão 0,6). */
  empateTema?: number
  /** Palavra rara de um tema só também aponta o tema (padrão true). */
  palavraExclusiva?: boolean
  /** Cada passo, na hora em que acontece (o Monitor de memórias acompanha ao vivo). */
  aoPasso?: (p: Passo) => void
}

// ---------- 1. palavras-chave ----------

const STOP = new Set(
  normalizarTermo(
    'a o e de da do das dos em no na nos nas um uma uns umas para pra por com sem que se ao aos as os isso esse essa este esta meu minha voce vc eu ele ela ja nao sim mais muito bom dia tem ter ser ta to vai vou faz fazer pode agora entao aqui ai la mas como qual quais quando onde porque pq tb tambem so eh foi era sao estou esta isso ok blz show certo cara liste listar lista mostre mostra funciona funcionar explica explique quero queria preciso precisa faca faz veja ver coloca coloque atualiza roda rodar deixa entendi me te'
  ).split(' ')
)
const palavrasDe = (t: string): string[] => normalizarTermo(t).match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []

interface Vocabulario {
  /** palavra → memórias que a contêm (título, resumo, texto, gatilhos, termos). */
  df: Map<string, Set<string>>
  /** Entidades: nome próprio (maiúscula no meio da frase, nunca minúscula no acervo), código, número. */
  entidades: Set<string>
  n: number
}
const vocabularios = new WeakMap<readonly FichaMemoria[], Vocabulario>()

function vocabulario(fichas: readonly FichaMemoria[]): Vocabulario {
  const pronto = vocabularios.get(fichas)
  if (pronto) return pronto
  const df = new Map<string, Set<string>>()
  const minusculas = new Set<string>()
  const maiusculas = new Set<string>()
  const entidades = new Set<string>()
  for (const f of fichas) {
    const tudo = [f.titulo, f.gancho, f.texto, ...f.gatilhos, ...f.termos].join(' \n ')
    for (const w of new Set(palavrasDe(tudo))) df.set(w, (df.get(w) ?? new Set()).add(f.id))
    for (const m of f.texto.matchAll(/(?<=[a-záéíóúâêôãõç,;:)] )([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wáéíóúâêôãõç-]{2,})/g)) maiusculas.add(normalizarTermo(m[1]))
    for (const m of tudo.matchAll(/(?<![\w])([a-záéíóúâêôãõç][\wáéíóúâêôãõç-]{2,})/g)) minusculas.add(normalizarTermo(m[1]))
    for (const m of tudo.matchAll(/\b[A-Za-z]{1,4}\d{1,4}\b|\b\d{4,}\b/g)) entidades.add(normalizarTermo(m[0]))
  }
  for (const w of maiusculas) if (!minusculas.has(w)) entidades.add(w)
  const v = { df, entidades, n: Math.max(1, fichas.length) }
  vocabularios.set(fichas, v)
  return v
}

/** As palavras-chave de um texto: só as que o acervo conhece, e não as comuns a ele todo. */
export function extrairPalavrasChave(texto: string, fichas: readonly FichaMemoria[], fonte: PalavraChave['fonte'], o: OpcoesDescida = {}): PalavraChave[] {
  const v = vocabulario(fichas)
  const doCatalogo = new Set([...(o.palavrasPorTema?.values() ?? [])].flat())
  const out = new Map<string, PalavraChave>()
  for (const w of palavrasDe(texto)) {
    if (STOP.has(w) || out.has(w)) continue
    const df = v.df.get(w)?.size ?? 0
    const catalogo = doCatalogo.has(w)
    if (!df && !catalogo) continue
    if (df > v.n * 0.25 && !catalogo) continue // aparece em 1/4 do acervo ou mais: não distingue nada
    out.set(w, { palavra: w, origem: v.entidades.has(w) ? 'entidade' : catalogo ? 'catalogo' : 'termo', peso: Number(Math.log((v.n + 1) / (df + 1)).toFixed(3)), fonte, memorias: [...(v.df.get(w) ?? [])].slice(0, 15) })
  }
  return [...out.values()].sort((a, b) => b.peso - a.peso || a.palavra.localeCompare(b.palavra))
}

// ---------- 2. tema ----------

function temaPelasPalavras(chaves: readonly PalavraChave[], ctx: ContextoBusca, o: OpcoesDescida): { tema: string | null; notas: Record<string, number> } {
  const v = vocabulario(ctx.fichas)
  const temaDe = new Map(ctx.fichas.map((f) => [f.id, f.tema]))
  const notas = new Map<string, number>()
  for (const k of chaves) {
    const ids = [...(v.df.get(k.palavra) ?? [])]
    const extra = k.origem === 'entidade' ? 2 : 1
    for (const id of ids) {
      const t = temaDe.get(id)!
      if (t === TEMA_GERAL) continue
      notas.set(t, (notas.get(t) ?? 0) + (extra * k.peso) / ids.length)
    }
    for (const [t, ws] of o.palavrasPorTema ?? []) if (ws.includes(k.palavra)) notas.set(t, (notas.get(t) ?? 0) + 2 * Math.max(1, k.peso))
  }
  const ord = [...notas].sort((a, b) => b[1] - a[1])
  const claro = ord[0] && ord[0][1] > 0 && ord[0][1] >= 1.5 * (ord[1]?.[1] ?? 0)
  return { tema: claro ? ord[0][0] : null, notas: Object.fromEntries(ord.slice(0, 5).map(([t, n]) => [t, Number(n.toFixed(3))])) }
}

// ---------- 3. descida ----------

/** Entre quantas primeiras do pedido SOZINHO (palavras ou sentido) a memória precisa estar para a árvore decidir. */
export const LIGADA_AO_PEDIDO = 20

/** A memória tem ligação com o pedido: entre as primeiras por palavras ou por sentido do pedido sozinho.
 *  Pedido sem assunto próprio ("pode seguir") não exige: aí quem fala é a conversa. */
export function ligadaAoPedido(f: { rSemPedido: number; rLexPedido: number } | undefined, pedidoProprio: boolean, limite = LIGADA_AO_PEDIDO): boolean {
  if (!pedidoProprio) return true
  return !!f && Math.min(f.rSemPedido, f.rLexPedido) <= limite
}

export async function descerPorNivel(
  pedido: string,
  conversa: string,
  ctx: ContextoBusca,
  modelo: ModeloEscolha,
  o: OpcoesDescida = {}
): Promise<ResultadoDescida> {
  const agora = o.agora ?? (() => performance.now())
  const t0 = agora()
  const passos: Passo[] = []
  const passo = (etapa: Passo['etapa'], dados: Passo['dados']): void => {
    const p = { etapa, ms: Number((agora() - t0).toFixed(1)), dados }
    passos.push(p)
    try {
      o.aoPasso?.(p)
    } catch {
      // quem acompanha nunca derruba a seleção
    }
  }
  const aposentadas = ctx.grafos.aposentadas()
  const ativas = ctx.fichas.filter((f) => !f.sempre && !aposentadas.has(f.id))

  // 1. palavras-chave
  let palavrasChave = extrairPalavrasChave(pedido, ativas, 'mensagem', o)
  if (!palavrasChave.length && conversa.trim()) palavrasChave = extrairPalavrasChave(conversa.slice(-600), ativas, 'conversa', o)
  passo('palavras-chave', { palavras: palavrasChave.slice(0, 12) })

  // 2. tema: votação das 5 primeiras da busca no acervo todo (89% nos 81 pedidos); as palavras-chave
  //    só mandam quando uma ENTIDADE aponta um tema com vitória clara (64% quando mandavam sempre).
  const busca = await candidatasComSinais(pedido, conversa, { ...ctx, fichas: ativas }, Math.min(o.candidatas ?? 20, ativas.length))
  const chances = new Map(busca.map((c) => [c.ficha.id, Number(chance(modelo, c.f).toFixed(3))]))
  const sinaisDe = new Map(busca.map((c) => [c.ficha.id, c.f]))
  // O pedido tem assunto próprio (palavra-chave da MENSAGEM) — "pode seguir" não tem e segue a conversa.
  const pedidoProprio = palavrasChave.some((k) => k.fonte === 'mensagem')
  // Palavra que só aparece nas memórias de UM tema (ex.: "pregao" → gabarito) também aponta o tema.
  const vocab = vocabulario(ativas)
  const temaDeId = new Map(ativas.map((f) => [f.id, f.tema]))
  const exclusiva = (k: PalavraChave): boolean => {
    const ts = new Set([...(vocab.df.get(k.palavra) ?? [])].map((id) => temaDeId.get(id)))
    return ts.size === 1 && !ts.has(TEMA_GERAL)
  }
  // Só no início da conversa: com conversa, a palavra exclusiva derrubou o tema certo de 88,9% para 75,6% (D74).
  const semConversa = !conversa.trim()
  // Palavra do CATÁLOGO de temas do usuário escrita NA MENSAGEM também manda (01/12: "o banco de dados do
  // ERP" numa conversa cheia de outro projeto votava o outro tema pela conversa, e as memórias erradas puxavam o agente
  // para o assunto errado). O catálogo é regra dele (D64) — diferente da palavra exclusiva, que com conversa
  // derrubou o tema certo (D74). Pendente: medir nos 81 pedidos conferidos (estão no Mac).
  const doCatalogoNaMensagem = (k: PalavraChave): boolean => k.origem === 'catalogo' && k.fonte === 'mensagem'
  const pelas = temaPelasPalavras(palavrasChave.filter((k) => k.origem === 'entidade' || doCatalogoNaMensagem(k) || (semConversa && o.palavraExclusiva !== false && exclusiva(k))), { ...ctx, fichas: ativas }, o)
  let tema = pelas.tema
  let temaPor: ResultadoDescida['temaPor'] = tema ? 'palavras-chave' : 'nenhum'
  let segundoTema: string | null = null
  // Votação das 5 primeiras da busca (fica no passo para o Monitor mostrar também os temas que perderam).
  const voto = new Map<string, number>()
  busca.slice(0, 5).forEach((c, i) => c.ficha.tema !== TEMA_GERAL && voto.set(c.ficha.tema, (voto.get(c.ficha.tema) ?? 0) + (5 - i)))
  const ord = [...voto].sort((a, b) => b[1] - a[1])
  // Sem palavra de tema na mensagem, vale o tema que a conversa já fixou (01/12: "neon? não está na VPS?",
  // duas mensagens depois de "o banco do ERP", voltava à votação e caía no outro tema pelas memórias com "VPS").
  // Palavras da conversa só entram quando a mensagem não tem nenhuma: tema delas não é "o que o usuário disse".
  const temaDaMensagem = temaPor === 'palavras-chave' && pedidoProprio
  // Solta o tema guardado quando a busca discorda com folga: nenhuma das candidatas é dele (01/12, 16:31:
  // um tema errado ficou preso por 5 buscas).
  let soltouTemaDaConversa = false
  if (!tema && o.temaDaConversa && ativas.some((f) => f.tema === o.temaDaConversa)) {
    if (busca.length && !busca.some((c) => c.ficha.tema === o.temaDaConversa)) soltouTemaDaConversa = true
    else {
      tema = o.temaDaConversa
      temaPor = 'conversa'
    }
  }
  if (!tema) {
    tema = ord[0]?.[0] ?? null
    if (tema) temaPor = 'busca'
    // Votação apertada: o tema pode estar errado — a IA olha também o 2º (nunca o acervo todo).
    if (ord[1] && ord[1][1] >= (o.empateTema ?? 0.6) * ord[0][1]) segundoTema = ord[1][0]
  }
  const temasIA = tema ? [tema, ...(segundoTema ? [segundoTema] : [])] : null
  passo('tema', { tema, por: temaPor, notasPalavras: pelas.notas, temasIA, votos: Object.fromEntries(ord) })

  // 3. degraus (dentro do tema; sem tema, no acervo todo) e, por último, as regras gerais
  const porDegrau = o.porDegrau ?? 3
  const max = o.max ?? 3
  const injetar: string[] = []
  const duvida: string[] = []
  let parouEm: Degrau | null = null
  const etapas: Array<{ degrau: Degrau; pool: FichaMemoria[] }> = [
    ...DEGRAUS.map((d) => ({ degrau: d.degrau, pool: ativas.filter((f) => (!tema || f.tema === tema) && f.tema !== TEMA_GERAL && d.niveis.includes(f.nivel)) })),
    { degrau: 'geral' as const, pool: ativas.filter((f) => f.tema === TEMA_GERAL) }
  ]
  // A nota de cada candidata vem da busca no acervo todo (onde o modelo foi calibrado); a descida
  // só decide a ORDEM em que os níveis são olhados e onde parar.
  for (const { degrau, pool } of etapas) {
    if (parouEm && degrau !== 'geral') continue
    if (!pool.length) {
      passo('degrau', { degrau, memorias: 0, candidatas: [], resultado: 'vazio', todas: [] })
      continue
    }
    const noDegrau = new Set(pool.map((f) => f.id))
    const comChance = busca.filter((c) => noDegrau.has(c.ficha.id)).slice(0, porDegrau).map((c) => ({ id: c.ficha.id, chance: chances.get(c.ficha.id)! })).sort((a, b) => b.chance - a.chance)
    // Certeza só com ligação ao PEDIDO: a chance alta pode vir só da conversa (peso 0,75) — numa mudança de
    // assunto, memórias do assunto antigo passavam de 0,80 estando entre as últimas para o pedido (01/12:
    // "eu tenho skill de banco de dados?" levou o token do monitor, 159º de 281 pelo pedido). Sem ligação,
    // a memória vai para a dúvida e a IA decide olhando o pedido.
    const barradas = comChance.filter((c) => c.chance >= modelo.alto && !ligadaAoPedido(sinaisDe.get(c.id), pedidoProprio)).map((c) => c.id)
    const fortes = comChance.filter((c) => c.chance >= modelo.alto && !barradas.includes(c.id)).map((c) => c.id)
    const fracas = [...barradas, ...comChance.filter((c) => c.chance >= modelo.baixo && c.chance < modelo.alto).map((c) => c.id)]
    for (const id of fortes) if (injetar.length < max) injetar.push(id)
    duvida.push(...fracas)
    const resultado = fortes.length ? 'forte' : fracas.length ? 'duvida' : comChance.length ? 'nada' : 'fora-da-busca'
    // Árvore completa no Monitor: TODAS as memórias do degrau, com a chance quando a busca a calculou
    // (as que ficaram fora das 20 mais parecidas com a mensagem não têm chance: null).
    const todas = pool.map((f) => ({ id: f.id, chance: chances.get(f.id) ?? null })).sort((a, b) => (b.chance ?? -1) - (a.chance ?? -1) || a.id.localeCompare(b.id))
    passo('degrau', { degrau, memorias: pool.length, candidatas: comChance, resultado, todas, ...(barradas.length ? { semLigacaoAoPedido: barradas } : {}) })
    if (fortes.length && degrau !== 'geral') parouEm = degrau
  }

  // grafo: substitui já saiu (aposentadas); contradição — fica a mais nova (E2)
  const final = semContradicao(injetar, ctx)
  const restoDuvida = [...new Set(duvida.filter((id) => !final.includes(id)))]
  const precisaIA = !final.length
  passo('decisao', { injetar: final, duvida: restoDuvida, precisaIA, parouEm, temasIA })
  const sinais = busca.map((c) => ({ id: c.ficha.id, chance: chances.get(c.ficha.id) ?? 0, f: c.f as Record<string, number> }))
  return { palavrasChave, tema, temaPor, temaDaMensagem, soltouTemaDaConversa, parouEm, injetar: final, duvida: restoDuvida, precisaIA, temasIA, passos, msTotal: Number((agora() - t0).toFixed(1)), sinais }
}
