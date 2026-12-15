/**
 * O bibliotecário (D11, D26, D28, D31; spec §7; REGRAS-MEMORIA §5): organiza o acervo em
 * temas e no grafo, FORA da conversa, de hora em hora. O memorista grava; ele arruma.
 *
 * Uma passada:
 *  1. temas — memória solta (sem `tema:` e em `geral`/pasta genérica) ganha o tema cujo
 *     perfil de sentido vence com folga clara (mecânico, D6). Desde D59 é SÓ SUGESTÃO no
 *     relatório (`gravarTemas` liga a gravação). Grupos de soltas ligadas entre si (Louvain)
 *     viram sugestão de tema novo;
 *  2. repetidas — par quase idêntico no mesmo tema: a mais nova fica, recebe o que só a outra
 *     dizia e `substitui: [outra]`; a outra é aposentada (nunca apagada);
 *  3. layout novo (D48) — datas vêm do banco (D42); gatilhos/termos das memórias antigas, pela
 *     IA, em lote, com teto de memórias por passada;
 *  4. níveis — por regra (fichas.ts), só contados no relatório; nada a gravar (D9, fase 1).
 *
 * Limites (o "não pode"): nunca apaga; nunca muda o corpo de uma memória além de ACRESCENTAR
 * o texto da repetida que ela absorve (D49); não mexe em `tema:` já declarado; não toca em
 * memória `sempre`; toda escrita passa pelo serviço de memória (CAS + varredura de segredos).
 * Modo `simulacao` (padrão, E2) só escreve o relatório: o usuário aprova antes de ligar.
 */
import { comCampos, dataCabecalho, faltaLayoutNovo, lerCampos, separar } from '../cabecalho'
import type { MemoryEntry } from '../../persistence/types'
import type { BibliotecarioModo } from '../../../shared/ipc'
import type { MemoryProposeInput } from '../../memory/memoryModel'
import { catalogoAtualizado, gruposSemTema, precisaDeTema, semLinhasRepetidas } from './bibliotecarioTemas'
import { NIVEIS, type Nivel, CATALOGO_TEMAS } from './fichas'
import type { BuscaPreparada } from './preparar'

export type ModoBibliotecario = BibliotecarioModo
export const BIBLIOTECARIO_AGENT = 'bibliotecario'

export interface OpcoesPassada {
  /** Cosseno mínimo para duas memórias contarem como repetidas (padrão 0,95: conservador). */
  corteRepetida?: number
  /** Teto de junções por passada (padrão 5). */
  maxJuncoes?: number
  /** Teto de memórias enviadas à IA por passada, num lote só (padrão 10). */
  loteIA?: number
  /** Pastas que não são tema (padrão `PASTAS_GENERICAS`). */
  pastasGenericas?: readonly string[]
  /** Grava o `tema:` que o plano decidiu (sem IA). Padrão false: só relatório. O app liga com a
   *  regra de certeza (REGRA_GRAVAR_TEMAS, D63); a regra antiga acertava ~15% no acervo caótico. */
  gravarTemas?: boolean
  /** Grava o tema que o memorista dá ao rearmonizar (só quando tem certeza; PROMPT_LAYOUT). O app
   *  liga (D66): nas 20 do banco, 20/20 coerentes. Padrão false. */
  gravarTemasIA?: boolean
}

export interface PlanoPassada {
  temas: Array<{ relPath: string; de: string; para: string; nota: number }>
  repetidas: Array<{ fica: string; sai: string; cos: number }>
  /** Memórias no layout antigo e o que falta em cada. */
  completar: Array<{ relPath: string; tema: boolean; datas: boolean; gatilhos: boolean }>
  gruposNovos: string[][]
  /** Temas que parecem o mesmo (nome em outra ordem ou com palavra a mais, e conteúdo
   *  parecido): só sugestão no relatório — juntar temas é decisão do usuário (P46). */
  temasParecidos: Array<{ a: string; b: string; cos: number }>
  niveis: Record<Nivel, number>
  /** Corpo novo do catálogo de temas (criar ou acrescentar temas); null = nada a mudar (D67). */
  catalogo?: string | null
}

/** Palavras do nome do tema (sem acento, minúsculas). */
function palavrasDoTema(tema: string): Set<string> {
  return new Set(tema.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
}

/**
 * Pares de temas com o nome "igual em outra ordem" ou um contido no outro
 * (`plataforma-2d` × `2d-plataforma`, `hub` × `2d-hub`) E perfil de sentido parecido.
 */
export function temasQueParecemOMesmo(temas: readonly string[], cos: (a: string, b: string) => number, corte = 0.6): Array<{ a: string; b: string; cos: number }> {
  const out: Array<{ a: string; b: string; cos: number }> = []
  const lista = [...temas].sort()
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const pa = palavrasDoTema(lista[i])
      const pb = palavrasDoTema(lista[j])
      const [menor, maior] = pa.size <= pb.size ? [pa, pb] : [pb, pa]
      if (!menor.size || ![...menor].every((w) => maior.has(w))) continue
      // A palavra A MAIS tem que ser um prefixo genérico ("2d" em "2d-hub" × "hub"). Específica
      // ("painel" em "x-painel" × "x") = produto dentro do tema da empresa, outro tema.
      const aMais = [...maior].filter((w) => !menor.has(w))
      if (aMais.some((w) => !(w.length <= 2 || /^\d/.test(w)))) continue
      const c = cos(lista[i], lista[j])
      if (c >= corte) out.push({ a: lista[i], b: lista[j], cos: Number(c.toFixed(3)) })
    }
  }
  return out.sort((x, y) => y.cos - x.cos)
}

/** Entrada mínima que a passada lê de cada memória (do serviço de memória). */
export type EntradaBibliotecario = Pick<MemoryEntry, 'relPath' | 'title' | 'hook' | 'body' | 'revision' | 'status' | 'createdAt' | 'updatedAt'> &
  Partial<Pick<MemoryEntry, 'originAgent'>>

/**
 * Pastas que agrupam por tipo, não por assunto: nunca viram tema e as memórias delas são
 * tratadas como soltas (P38). A comparação ignora maiúsculas e acentos.
 */
// Medir "genérica" pelo conteúdo foi testado (dispersão, vizinho mais próximo) e falhou: com 2
// projetos marcava um projeto de cliente como genérico. Fica a lista de nomes.
export const PASTAS_GENERICAS = [
  'projetos', 'projects', 'outros', 'misc', 'diversos', 'notas', 'inbox', 'geral', 'memorias', 'memories', 'temp',
  'coisas', 'importante', 'trabalho', 'rascunhos', 'rascunho', 'ideias', 'lembretes', 'pendentes', 'pendente', 'arquivo', 'tarefas', 'todo', 'anotacoes'
]

/**
 * De onde vêm as datas do cabeçalho (D42). Memória IMPORTADA de arquivo e nunca editada no
 * banco tem `created_at` = hora da importação, não a idade real: aí vale a data do arquivo.
 * Sem data confiável, não inventa (devolve null e o campo fica vazio).
 */
export function datasConfiaveis(e: EntradaBibliotecario, mtime: number | null): { criada: number; modificada: number } | null {
  if (e.originAgent === 'import' && e.revision <= 1) return mtime === null ? null : { criada: mtime, modificada: mtime }
  const criada = Date.parse(e.createdAt)
  const modificada = Date.parse(e.updatedAt)
  return Number.isFinite(criada) && Number.isFinite(modificada) ? { criada, modificada } : null
}

const palavrasDe = (t: string): Set<string> =>
  new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 3))
const numerosDe = (t: string): string => [...new Set(t.match(/\d+(?:[.,]\d+)?/g) ?? [])].sort().join('|')

/**
 * Travas da junção de repetidas (P55, medido em 28/11). O sentido sozinho não basta: no e5,
 * memórias DIFERENTES do mesmo projeto chegam a 0,96 (reais: 53 pares ≥ 0,9, nenhum repetido) e
 * uma contradição difere só num número ("às 6h" × "às 7h"). Repetida de verdade tem os mesmos
 * números e repete as mesmas palavras (caótico: ≥ 46% em comum; reais diferentes: ≤ 18%).
 */
export function pareceRepetida(textoA: string, textoB: string, minPalavras = 0.4): boolean {
  if (numerosDe(textoA) !== numerosDe(textoB)) return false
  const a = palavrasDe(textoA)
  const b = palavrasDe(textoB)
  let comuns = 0
  for (const w of a) if (b.has(w)) comuns++
  return comuns / (a.size + b.size - comuns || 1) >= minPalavras
}

/** O que a passada precisa decidir: só leitura, sem efeito. Determinístico. */
export function planejarPassada(entries: readonly EntradaBibliotecario[], prep: BuscaPreparada, o: OpcoesPassada = {}): PlanoPassada {
  const { fichas, sentido, grafos } = prep.ctx
  // O catálogo de temas (D64) mora na pasta de memórias mas não é memória: nada de layout nem junção.
  const ativas = new Map(entries.filter((e) => e.status === 'active' && e.relPath !== CATALOGO_TEMAS).map((e) => [e.relPath, e]))
  const fichaDe = new Map(fichas.map((f) => [f.id, f]))
  // Memória no layout antigo espera o memorista rearmonizar (D66): tema, repetidas e catálogo só
  // olham as que já têm o cabeçalho novo — senão a regra mecânica decide antes dele, às cegas.
  const pronta = (id: string): boolean => !faltaLayoutNovo(ativas.get(id)?.body ?? '').gatilhos
  const temas = prep.sugestoes
    .filter((s) => s.para && s.para !== s.de && ativas.has(s.id) && pronta(s.id) && !fichaDe.get(s.id)?.sempre)
    .map((s) => ({ relPath: s.id, de: s.de, para: s.para!, nota: Number(s.nota.toFixed(3)) }))

  // e5 + travas (P55): acha 29 de 41 repetidas reescritas sem juntar nada errado (MiniLM 0,95: 1 de 41).
  const sentidoRep = prep.sentidoRepetidas ?? sentido
  const corte = o.corteRepetida ?? (prep.sentidoRepetidas ? 0.93 : 0.95)
  const repetidas: PlanoPassada['repetidas'] = []
  const usadas = new Set<string>()
  const candidatas = fichas.filter((f) => ativas.has(f.id) && pronta(f.id) && !f.sempre)
  for (let i = 0; i < candidatas.length; i++) {
    for (let j = i + 1; j < candidatas.length; j++) {
      const a = candidatas[i]
      const b = candidatas[j]
      if (a.tema !== b.tema || usadas.has(a.id) || usadas.has(b.id)) continue
      if (grafos.contradiz(a.id).includes(b.id)) continue // conflito declarado não é repetição
      const cos = sentidoRep.cos(sentidoRep.vetor(a.id), sentidoRep.vetor(b.id))
      if (cos < corte || !pareceRepetida(a.texto, b.texto)) continue
      // Fica a modificada por último (é a versão vigente); empate → a de texto maior.
      const ma = a.modificadaEm ?? a.criadaEm ?? 0
      const mb = b.modificadaEm ?? b.criadaEm ?? 0
      const [fica, sai] = ma > mb || (ma === mb && a.texto.length >= b.texto.length) ? [a, b] : [b, a]
      repetidas.push({ fica: fica.id, sai: sai.id, cos: Number(cos.toFixed(3)) })
      usadas.add(a.id)
      usadas.add(b.id)
    }
  }
  repetidas.sort((x, y) => y.cos - x.cos || x.fica.localeCompare(y.fica))

  const sai = new Set(repetidas.map((r) => r.sai))
  const completar = [...ativas.values()]
    .filter((e) => !sai.has(e.relPath) && !fichaDe.get(e.relPath)?.sempre)
    .map((e) => ({ relPath: e.relPath, ...faltaLayoutNovo(e.body) }))
    .filter((c) => c.tema || c.datas || c.gatilhos)
    .sort((a, b) => a.relPath.localeCompare(b.relPath))

  const movidas = new Set(temas.map((t) => t.relPath))
  const genericas = new Set(o.pastasGenericas ?? PASTAS_GENERICAS)
  const semTema = new Set(fichas.filter((f) => precisaDeTema(f, genericas) && !movidas.has(f.id)).map((f) => f.id))
  const niveis = Object.fromEntries(NIVEIS.map((n) => [n, 0])) as Record<Nivel, number>
  for (const f of fichas) niveis[f.nivel]++
  const nomesTemas = sentido.temas().filter((t) => !genericas.has(t) && t !== 'geral')
  // e5 (sentidoRepetidas presente): 0,927 é o mesmo ponto que o 0,6 do MiniLM nas memórias reais (29/11).
  const temasParecidos = temasQueParecemOMesmo(nomesTemas, (a, b) => sentido.cos(sentido.perfil(a), sentido.perfil(b)), prep.sentidoRepetidas ? 0.927 : 0.6)
  const atualCatalogo = entries.find((e) => e.status === 'active' && e.relPath === CATALOGO_TEMAS)?.body ?? null
  const catalogo = catalogoAtualizado(atualCatalogo, fichas.filter((f) => ativas.has(f.id) && pronta(f.id)), genericas)
  return { temas, repetidas, completar, gruposNovos: gruposSemTema(grafos.memorias, semTema), temasParecidos, niveis, catalogo }
}

/**
 * Pergunta à IA (caminho do app, sem chave de API). `null` = sem resposta. Pode devolver
 * também os tokens gastos, que vão para o relatório da passada (a medida de custo do projeto).
 */
export type PerguntarIA = (prompt: string) => Promise<string | null | { texto: string; tokens: number }>

/**
 * Rearmonizar memória antiga no layout novo com as regras do MEMORISTA (D66): o cabeçalho para
 * achar e o tema pelo ASSUNTO, só com certeza — sem certeza vem null e o tema fica com a regra
 * mecânica do bibliotecário. O corpo nunca muda (D49).
 */
export const PROMPT_LAYOUT = `Você é o memorista. Estas memórias já existem, num formato antigo: escreva o CABEÇALHO do layout novo de cada uma, para ela ser ACHADA depois. NÃO reescreva o texto.
Para cada memória:
- "tema": o projeto ou assunto de que a memória TRATA — não a pasta onde ela foi guardada (ela pode ter nascido na conversa de outro projeto). Use um de TEMAS EXISTENTES ou do CATÁLOGO quando servir, em kebab-case; "geral" só para o que vale em qualquer projeto (idioma, jeito de responder). Se NÃO tiver certeza do assunto, use null: o bibliotecário decide depois. Melhor null do que chute.
- "gatilhos": 3 a 6 frases curtas de como ESTE usuário pediria algo em que a memória importa, informal e curto. Varie: pedido direto, reclamação, pergunta curta.
- "termos": até 10 nomes próprios, siglas, números e sinônimos do assunto.
- "importancia": 5 = correção ou regra que, esquecida, causa erro; 3 = útil; 1 = detalhe.
- "contexto": em uma linha, de que trabalho a memória saiu.
Nunca copie senha, token ou chave para esses campos.
Responda SOMENTE com JSON: {"<caminho>": {"tema": "..." ou null, "gatilhos": ["..."], "termos": ["..."], "importancia": 1-5, "contexto": "..."}}`

export interface LayoutIA {
  tema?: string
  gatilhos: string[]
  termos: string[]
  importancia?: number
  contexto?: string
}

/**
 * O juiz da resposta da IA: código, não "parece certo". Só caminhos pedidos; de 1 a 6
 * gatilhos e até 10 termos, curtos, sem repetição; tema em kebab-case. O resto é descartado.
 */
export function lerLayoutIA(resposta: string, pedidos: ReadonlySet<string>): Map<string, LayoutIA> {
  const out = new Map<string, LayoutIA>()
  const json = /\{[\s\S]*\}/.exec(resposta ?? '')?.[0]
  if (!json) return out
  let dados: unknown
  try {
    dados = JSON.parse(json)
  } catch {
    return out
  }
  if (!dados || typeof dados !== 'object') return out
  const lista = (v: unknown, max: number): string[] =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean))].slice(0, max)
      : []
  for (const [caminho, v] of Object.entries(dados as Record<string, unknown>)) {
    if (!pedidos.has(caminho) || !v || typeof v !== 'object') continue
    const d = v as Record<string, unknown>
    const gatilhos = lista(d.gatilhos, 6)
    if (!gatilhos.length) continue
    const tema = typeof d.tema === 'string' ? d.tema.trim().toLowerCase() : ''
    const imp = Number(d.importancia)
    const contexto = typeof d.contexto === 'string' ? d.contexto.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    out.set(caminho, {
      gatilhos,
      termos: lista(d.termos, 10),
      ...(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tema) ? { tema } : {}),
      ...(Number.isInteger(imp) && imp >= 1 && imp <= 5 ? { importancia: imp } : {}),
      ...(contexto ? { contexto } : {})
    })
  }
  return out
}

export interface MudancaPassada {
  relPath: string
  acao: 'tema' | 'juntar' | 'aposentar' | 'datas' | 'gatilhos' | 'catalogo' | 'mover'
  detalhe: string
}

export interface PortaMemoria {
  propose(input: MemoryProposeInput): Promise<unknown>
  applyPending(): Promise<unknown>
}

class CatalogoOcupado extends Error {}

export interface DepsAplicar {
  memory: PortaMemoria
  perguntar?: PerguntarIA
  /** Varredura de segredos antes de gravar (o mesmo `sanitizeProposal` do memorista). */
  sanitize(input: MemoryProposeInput): Promise<MemoryProposeInput>
  temasExistentes: readonly string[]
  /** O caminho já tem entrada no banco (ativa OU aposentada), lido na hora: a lista da passada pode estar velha
   *  (outro PC acabou de mandar pela sincronização). Sem isto, "create" colidia a cada passada (relatório 01/12). */
  caminhoOcupado?(relPath: string): Promise<boolean>
  now: number
  /** Data de modificação do arquivo da memória (ms), ou null. Ver `datasConfiaveis`. */
  mtime?(relPath: string): number | null
}

export interface ResultadoAplicar {
  mudancas: MudancaPassada[]
  /** Memórias que a IA deveria completar e ficaram para a próxima passada. */
  pendentesIA: number
  chamadasIA: number
  /** Tokens gastos pela IA nesta passada (0 se o provedor não informou). */
  tokensIA: number
  falhas: number
  /** Memórias que a trava não deixou gravar (o texto teria mudado). Deveria ser sempre vazio. */
  bloqueadas?: string[]
  /** Os temas do plano não foram gravados (ver `OpcoesPassada.gravarTemas`). */
  temasSoSugestao?: boolean
}

const PASTAS_DE_NIVEL = new Set(['rapidas', 'curto-prazo', 'medio-prazo', 'longo-prazo', 'observacoes'])

/** O tema que a pasta já dá à memória: a primeira pasta do caminho (sem as de nível); na raiz, "geral". */
export function temaDaPasta(relPath: string): string {
  const primeira = relPath.split('/').length > 1 ? relPath.split('/')[0].toLowerCase() : ''
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(primeira) && !PASTAS_DE_NIVEL.has(primeira) ? primeira : 'geral'
}

/** Corpo comparável (sem cabeçalho; finais de linha e espaços nas pontas normalizados). */
function corpoDe(conteudo: string): string {
  return separar(conteudo).corpo.replace(/\r\n/g, '\n').trim()
}

/**
 * A trava do modo ligado: o texto da memória continua o mesmo (só o cabeçalho mudou); numa
 * junção, o texto antigo continua inteiro no começo e só ganha o da repetida no fim.
 */
export function textoPreservado(antes: string, depois: string, juntou: boolean): boolean {
  const a = corpoDe(antes)
  const d = corpoDe(depois)
  return juntou ? d.startsWith(a) : d === a
}

/**
 * Executa o plano (modo `ligado`). Junta todas as mudanças de uma memória numa versão só,
 * com o bibliotecário como autor; propostas recusadas não derrubam as outras.
 */
export async function aplicarPassada(
  plano: PlanoPassada,
  entries: readonly EntradaBibliotecario[],
  deps: DepsAplicar,
  o: OpcoesPassada = {}
): Promise<ResultadoAplicar> {
  const porCaminho = new Map(entries.filter((e) => e.status === 'active').map((e) => [e.relPath, e]))
  const corpo = new Map<string, string>()
  const mudancas: MudancaPassada[] = []
  const texto = (relPath: string): string => corpo.get(relPath) ?? porCaminho.get(relPath)!.body
  const declarou = (relPath: string): boolean => !!lerCampos(porCaminho.get(relPath)?.body ?? '').tema

  // 2. repetidas: a que fica absorve o que só a outra dizia; a outra é aposentada.
  const aposentar: string[] = []
  for (const r of plano.repetidas.slice(0, o.maxJuncoes ?? 5)) {
    if (!porCaminho.has(r.fica) || !porCaminho.has(r.sai)) continue
    const extra = separar(porCaminho.get(r.sai)!.body).corpo.trim()
    const atual = texto(r.fica)
    const somado = atual.includes(extra) ? atual : `${atual.trimEnd()}\n\n${extra}\n`
    const antes = lerCampos(somado).substitui ?? []
    corpo.set(r.fica, comCampos(somado, { substitui: [...new Set([...antes, r.sai])] }))
    aposentar.push(r.sai)
    mudancas.push({ relPath: r.fica, acao: 'juntar', detalhe: `absorveu ${r.sai} (cosseno ${r.cos})` })
    mudancas.push({ relPath: r.sai, acao: 'aposentar', detalhe: `repetida de ${r.fica}` })
  }
  const saindo = new Set(aposentar)

  // 1. temas das soltas (mecânico) — só com `gravarTemas`; senão ficam no relatório.
  const gravarTemas = o.gravarTemas === true
  for (const t of gravarTemas ? plano.temas : []) {
    if (saindo.has(t.relPath) || !porCaminho.has(t.relPath) || declarou(t.relPath)) continue
    corpo.set(t.relPath, comCampos(texto(t.relPath), { tema: t.para }))
    mudancas.push({ relPath: t.relPath, acao: 'tema', detalhe: `${t.de} → ${t.para} (nota ${t.nota})` })
  }

  // 3a. datas do banco (D42) ou do arquivo, sem IA; sem data confiável, não escreve.
  for (const c of plano.completar) {
    const e = porCaminho.get(c.relPath)
    if (!c.datas || !e || saindo.has(c.relPath)) continue
    const fonte = datasConfiaveis(e, deps.mtime?.(c.relPath) ?? null)
    if (!fonte) continue
    const atuais = lerCampos(texto(c.relPath))
    const criada = atuais.criada ?? dataCabecalho(fonte.criada)
    const modificada = atuais.modificada ?? dataCabecalho(fonte.modificada)
    corpo.set(c.relPath, comCampos(texto(c.relPath), { criada, modificada }))
    mudancas.push({ relPath: c.relPath, acao: 'datas', detalhe: `criada ${criada}, modificada ${modificada}` })
  }

  // 3b. gatilhos/termos pela IA, um lote por passada (o freio do laço). Entram também as que já têm
  // gatilhos mas nunca ganharam tema (nem a regra mecânica decidiu nesta passada): sem isto ficavam
  // paradas para sempre (relatório 15/12: 80 memórias, "Chamadas à IA: 0").
  const temaDaIA = o.gravarTemasIA === true
  const temaMecanico = new Set(gravarTemas ? plano.temas.map((t) => t.relPath) : [])
  const faltamGatilhos = plano.completar.filter(
    (c) => (c.gatilhos || (temaDaIA && c.tema && !temaMecanico.has(c.relPath))) && porCaminho.has(c.relPath) && !saindo.has(c.relPath)
  )
  const lote = faltamGatilhos.slice(0, o.loteIA ?? 10)
  let chamadasIA = 0
  let tokensIA = 0
  if (lote.length && deps.perguntar) {
    chamadasIA = 1
    const catalogo = entries.find((e) => e.relPath === CATALOGO_TEMAS)?.body.trim()
    const pergunta = `TEMAS EXISTENTES: ${deps.temasExistentes.join(', ') || '(nenhum)'}\n${catalogo ? `\nCATÁLOGO (palavras de cada tema):\n${catalogo}\n` : ''}\n# MEMÓRIAS\n\n${lote
      .map((c) => `### ${c.relPath}\n${separar(porCaminho.get(c.relPath)!.body).corpo.slice(0, 2500)}`)
      .join('\n\n')}`
    let resposta: string | null = null
    try {
      const r = await deps.perguntar(`${PROMPT_LAYOUT}\n\n---\n\n${pergunta}`)
      if (r && typeof r === 'object') {
        resposta = r.texto
        tokensIA += r.tokens
      } else resposta = r
    } catch {
      resposta = null
    }
    const layout = lerLayoutIA(resposta ?? '', new Set(lote.map((c) => c.relPath)))
    for (const [relPath, d] of layout) {
      const atuais = lerCampos(texto(relPath))
      const soTema = !!atuais.gatilhos?.length
      // Só faltava o tema e a IA não teve certeza: fica o da pasta onde ela já está, para não
      // voltar à IA a cada passada.
      const temaIA = d.tema ?? (soTema ? temaDaPasta(relPath) : undefined)
      const tema = temaDaIA && temaIA && !declarou(relPath) && !temaMecanico.has(relPath) && !plano.temas.some((t) => t.relPath === relPath) ? temaIA : undefined
      if (soTema && !tema) continue
      // Gatilhos, termos, importância e contexto só onde ainda não há (podem ter sido escritos por quem viu a conversa).
      corpo.set(relPath, comCampos(texto(relPath), {
        ...(soTema ? {} : { gatilhos: d.gatilhos }),
        termos: d.termos.length && !atuais.termos?.length ? d.termos : undefined,
        ...(tema ? { tema } : {}),
        ...(d.importancia && !atuais.importancia ? { importancia: String(d.importancia) } : {}),
        ...(d.contexto && !atuais.contexto ? { contexto: d.contexto } : {})
      }))
      mudancas.push(
        soTema
          ? { relPath, acao: 'tema', detalhe: `tema ${tema} (pela IA${d.tema ? '' : ', sem certeza: o da pasta'})` }
          : { relPath, acao: 'gatilhos', detalhe: `${d.gatilhos.length} gatilhos${tema ? `, tema ${tema}` : ''}` }
      )
    }
  }

  let falhas = 0
  let gravou = false
  const bloqueadas: string[] = []
  const base = { proposedBy: BIBLIOTECARIO_AGENT, originAgent: BIBLIOTECARIO_AGENT }
  const absorveu = new Set(mudancas.filter((m) => m.acao === 'juntar').map((m) => m.relPath))
  for (const [relPath, body] of corpo) {
    const e = porCaminho.get(relPath)!
    // Trava (ligado por padrão, ninguém aprova antes): o TEXTO da memória não pode mudar — só o
    // cabeçalho ganha campos. Na junção, o texto antigo tem que continuar inteiro no começo.
    if (!textoPreservado(e.body, body, absorveu.has(relPath))) {
      falhas++
      bloqueadas.push(relPath)
      continue
    }
    try {
      await deps.memory.propose(await deps.sanitize({ op: 'update', relPath, title: e.title, hook: e.hook, body, expectedRevision: e.revision, ...base }))
      gravou = true
    } catch {
      falhas++
    }
  }
  // Catálogo de temas (D67): cria se não existir, senão só acrescenta linhas no fim.
  if (plano.catalogo) {
    const atual = entries.find((e) => e.status === 'active' && e.relPath === CATALOGO_TEMAS)
    try {
      // Já existe no banco (chegou de outro PC ou está aposentado): não cria por cima; a próxima passada vê.
      if (!atual && (await deps.caminhoOcupado?.(CATALOGO_TEMAS))) throw new CatalogoOcupado()
      if (!atual) await deps.memory.propose(await deps.sanitize({ op: 'create', relPath: CATALOGO_TEMAS, title: 'Catálogo de temas', hook: 'Palavras de cada assunto, para pôr cada memória no tema certo', body: plano.catalogo, ...base }))
      else if (plano.catalogo.startsWith(semLinhasRepetidas(atual.body).replace(/\s*$/, ''))) await deps.memory.propose(await deps.sanitize({ op: 'update', relPath: CATALOGO_TEMAS, title: atual.title, hook: atual.hook, body: plano.catalogo, expectedRevision: atual.revision, ...base }))
      else throw new Error('catálogo mudou')
      mudancas.push({ relPath: CATALOGO_TEMAS, acao: 'catalogo', detalhe: atual ? 'temas novos acrescentados' : 'catálogo criado' })
      gravou = true
    } catch (e) {
      if (!(e instanceof CatalogoOcupado)) falhas++
    }
  }
  for (const relPath of aposentar) {
    try {
      await deps.memory.propose({ op: 'retire', relPath, expectedRevision: porCaminho.get(relPath)!.revision, ...base })
      gravou = true
    } catch {
      falhas++
    }
  }
  if (gravou) await deps.memory.applyPending()
  const noLote = new Set(lote.map((c) => c.relPath))
  const completadas = new Set(mudancas.filter((m) => m.acao === 'gatilhos' || (m.acao === 'tema' && noLote.has(m.relPath))).map((m) => m.relPath))
  return { mudancas, pendentesIA: faltamGatilhos.filter((c) => !completadas.has(c.relPath)).length, chamadasIA, tokensIA, falhas, bloqueadas, temasSoSugestao: !gravarTemas }
}

/** Relatório legível da passada (o que o usuário lê para aprovar a simulação). */
export function relatorioMarkdown(modo: ModoBibliotecario, plano: PlanoPassada, quando: number, r?: ResultadoAplicar): string {
  const l: string[] = [`# Bibliotecário — passada de ${new Date(quando).toLocaleString('pt-BR')}`, '', `Modo: **${modo}**${modo === 'simulacao' ? ' (nada foi gravado)' : ''}`, '']
  const soSugestao = modo === 'simulacao' || r?.temasSoSugestao
  l.push(`## Temas para memórias soltas (${plano.temas.length})${soSugestao ? ' — só sugestão, não gravados' : ''}`, ...plano.temas.map((t) => `- ${t.relPath}: ${t.de} → **${t.para}** (nota ${t.nota})`), '')
  l.push(`## Repetidas (${plano.repetidas.length})`, ...plano.repetidas.map((x) => `- fica **${x.fica}**, sai ${x.sai} (cosseno ${x.cos})`), '')
  const conta = (k: 'tema' | 'datas' | 'gatilhos'): number => plano.completar.filter((c) => c[k]).length
  l.push(`## Layout antigo`, `- sem tema declarado: ${conta('tema')} · sem datas: ${conta('datas')} · sem gatilhos: ${conta('gatilhos')}`, '')
  l.push(`## Sugestões de tema novo (${plano.gruposNovos.length})`, ...plano.gruposNovos.map((g) => `- ${g.join(', ')}`), '')
  const parecidos = plano.temasParecidos ?? []
  l.push(`## Temas que parecem o mesmo — juntar? (${parecidos.length})`, ...parecidos.map((t) => `- **${t.a}** e **${t.b}** (conteúdo parecido: ${t.cos})`), '')
  l.push(`## Níveis (regra)`, `- ${NIVEIS.map((n) => `${n}: ${plano.niveis[n]}`).join(' · ')}`, '')
  if (r) {
    l.push(`## O que foi gravado (${r.mudancas.length})`, ...r.mudancas.map((m) => `- ${m.acao} · ${m.relPath}: ${m.detalhe}`), '')
    l.push(`Chamadas à IA: ${r.chamadasIA} · tokens: ${(r.tokensIA ?? 0).toLocaleString('pt-BR')} · ficaram para a próxima: ${r.pendentesIA} · recusadas: ${r.falhas}`)
    if (r.bloqueadas?.length) l.push('', `**Travadas pela segurança (o texto teria mudado; não gravadas): ${r.bloqueadas.join(', ')}**`)
  }
  return l.join('\n')
}
