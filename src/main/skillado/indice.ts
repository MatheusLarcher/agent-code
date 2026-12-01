/**
 * Skillado — o índice e a nota de cada skill para um pedido (o mesmo caminho das memórias: conta
 * primeiro, IA só na dúvida). Funções puras sobre fichas e vetores: o app, os testes e o script de
 * medição (scripts/skillado/medir.ts) usam as mesmas.
 *
 * Sinais por skill: palavras (MiniSearch sobre nome, descrição, "quando usar" e as regras do
 * usuário), sentido (cosseno e5 entre o pedido e a ficha) e regra do usuário (o CLAUDE.md diz
 * "componente React → `react-patterns`": frase dele que bate com o pedido vale muito).
 */
import MiniSearch from 'minisearch'
import { normalizarTermo } from '../memoria/orquestracao/catalogo'

export interface FichaSkill {
  /** O nome que a ferramenta Skill aceita (pasta, ou `plugin:nome`). */
  nome: string
  descricao: string
  /** Frases de "quando usar" tiradas da descrição e do corpo ("Use when…", "Use quando…"). */
  quando: string[]
  /** Frases das regras do usuário que apontam para esta skill (CLAUDE.md, AGENTS.md). */
  regras: string[]
  /** Caminho do SKILL.md (vazio para skills embutidas no CLI). */
  arquivo: string
}

export interface Candidata {
  nome: string
  /** Cosseno e5 entre o pedido e a ficha. */
  cos: number
  /** Nota RRF (k = 10) de palavras e sentido. */
  rrf: number
  /** Posições (1 = melhor; 0 = fora da busca por palavras). */
  rSem: number
  rLex: number
  /** Uma regra do usuário bateu com o pedido. */
  regra: boolean
}

const RRF_K = 10
const STOP = new Set(
  normalizarTermo('a o e de da do das dos em no na nos nas um uma para pra por com sem que se ao os as isso esse essa este esta me te use usar quando when the and or for with to of in on is be').split(' ')
)

/** As frases de "quando usar" de um texto de skill. */
export function frasesQuando(texto: string): string[] {
  const out: string[] = []
  for (const m of texto.matchAll(/(?:use (?:this |it )?(?:when|for|to)|trigger[s]?(?: on| when)?|use (?:quando|para|ao)|usar (?:quando|para|ao))[:\s]+([^.\n]{8,240})/gi)) out.push(m[1].trim())
  return [...new Set(out)].slice(0, 12)
}

/**
 * As regras de roteamento do usuário: linhas com "→ `skill`" (uma linha pode ter várias, separadas por
 * ";"). Devolve skill → frases que a apontam.
 */
export function regrasDoUsuario(textos: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const texto of textos) {
    for (const linha of texto.split('\n')) {
      for (const trecho of linha.split(';')) {
        const m = /^\s*[-*]?\s*(.+?)\s*(?:→|->)\s*(.+)$/.exec(trecho)
        if (!m) continue
        const frase = m[1].replace(/[`*]/g, '').trim()
        for (const s of m[2].matchAll(/`([\w:.-]+)`/g)) out.set(s[1], [...(out.get(s[1]) ?? []), frase])
      }
    }
  }
  return out
}

/** O texto que vira vetor (prefixo "passage:" do e5 aplicado por quem embute). */
export function textoDaFicha(f: FichaSkill): string {
  return [`${f.nome}: ${f.descricao}`, ...f.quando, ...f.regras].join('. ').slice(0, 1500)
}

/** O que o Skillado lê de cada mensagem: o pedido, o fim da conversa e os arquivos que o agente mexeu. */
export interface EntradaSkillado {
  pedido: string
  conversa?: string
  arquivos?: readonly string[]
}

/** Vetores do pedido e da conversa (já com o prefixo "query:" do e5). */
export interface VetoresEntrada {
  pedido: readonly number[]
  conversa?: readonly number[]
}

export interface OpcoesIndice {
  /** Peso da conversa contra o pedido (padrão 0,6): "pode seguir" não diz nada sozinho. */
  pesoConversa?: number
  /** Peso dos arquivos mexidos (padrão 0,5): um .tsx diz "React". */
  pesoArquivos?: number
}

export interface IndiceSkills {
  fichas: readonly FichaSkill[]
  /** Candidatas da mensagem, melhor primeiro. */
  candidatas(e: EntradaSkillado, q: VetoresEntrada, n?: number): Candidata[]
}

/** Dica de assunto pela extensão do arquivo (vocabulário que as descrições das skills usam). */
const DICA_EXTENSAO: Record<string, string> = {
  tsx: 'react component frontend', jsx: 'react component frontend', css: 'css layout style frontend', scss: 'css layout style frontend',
  html: 'html page frontend', vue: 'vue component frontend', py: 'python', sql: 'postgres sql database query', prisma: 'database schema',
  pptx: 'pptx presentation slides deck', xlsx: 'xlsx spreadsheet excel', csv: 'spreadsheet csv data', docx: 'docx word document',
  pdf: 'pdf document', md: 'markdown documentation', test: 'test testing', spec: 'test testing'
}

/** Os arquivos viram texto de busca: nome sem extensão, pastas e a dica da extensão. */
export function textoDosArquivos(arquivos: readonly string[]): string {
  const partes: string[] = []
  for (const a of arquivos) {
    const nome = a.split(/[\\/]/).pop() ?? a
    const pedacos = nome.toLowerCase().split('.')
    // Só o nome do arquivo: as pastas trazem nome de projeto ("Projeto-X") que puxa skill errada.
    partes.push(pedacos[0].replace(/[._-]+/g, ' '))
    for (const p of pedacos.slice(1)) if (DICA_EXTENSAO[p]) partes.push(DICA_EXTENSAO[p])
    if (/vite\.config/i.test(nome)) partes.push('vite config')
  }
  return partes.join(' ')
}

/** Vetor menos a média de todas as fichas, normalizado: tira o "ímã" (hubness) do e5. */
function centrar(v: readonly number[], media: readonly number[]): number[] {
  const c = v.map((x, i) => x - (media[i] ?? 0))
  const n = Math.hypot(...c) || 1
  return c.map((x) => x / n)
}

function cos(a: readonly number[] | undefined, b: readonly number[] | undefined): number {
  if (!a || !b || a.length !== b.length || !a.length) return 0
  let d = 0
  for (let i = 0; i < a.length; i++) d += a[i] * b[i]
  return d
}

/** As palavras de uma frase de regra que importam (sem as vazias). */
const termos = (t: string): string[] => normalizarTermo(t).match(/[a-z0-9][a-z0-9-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? []

/**
 * Regra bate quando o texto traz UMA das alternativas dela inteira. A regra é uma lista de alternativas
 * ("Tela, página, componente, layout ou CSS"): basta "tela"; numa alternativa com várias palavras
 * ("testes de React"), todas. Palavra do texto que começa igual (5+ letras) também vale ("componentes").
 */
export function regraBate(frase: string, texto: string): boolean {
  const p = termos(texto)
  const tem = (w: string): boolean => p.some((x) => x === w || (x.length >= 5 && w.length >= 5 && (x.startsWith(w) || w.startsWith(x))))
  return frase
    .split(/,|;|\/|\s+ou\s+|\s+e\s+|\s+or\s+|\s+and\s+/i)
    .map((alt) => termos(alt))
    .some((ws) => ws.length > 0 && ws.every(tem))
}

export function montarIndice(fichas: readonly FichaSkill[], vetores: ReadonlyMap<string, readonly number[]>, o: OpcoesIndice = {}): IndiceSkills {
  const busca = new MiniSearch<FichaSkill & { id: string }>({
    idField: 'id',
    fields: ['nome', 'descricao', 'quando', 'regras'],
    extractField: (doc, campo) => {
      const v = (doc as unknown as Record<string, unknown>)[campo]
      return Array.isArray(v) ? v.join(' ') : String(v ?? '')
    },
    processTerm: (t) => {
      const n = normalizarTermo(t)
      return n.length < 3 || STOP.has(n) ? null : n
    },
    searchOptions: { boost: { nome: 2, regras: 3, quando: 1.5 }, fuzzy: 0.2, prefix: true, combineWith: 'OR' }
  })
  busca.addAll(fichas.map((f) => ({ ...f, id: f.nome })))
  const lista = fichas.map((f) => vetores.get(f.nome)).filter((v): v is readonly number[] => !!v?.length)
  const dim = lista[0]?.length ?? 0
  const media = Array.from({ length: dim }, (_, i) => lista.reduce((s, v) => s + v[i], 0) / Math.max(1, lista.length))
  const centrados = new Map(fichas.map((f) => [f.nome, vetores.get(f.nome)?.length ? centrar(vetores.get(f.nome)!, media) : undefined]))
  const posicoesLex = (texto: string): Map<string, number> =>
    texto.trim() ? new Map(busca.search(texto.slice(0, 2000)).map((r, i) => [String(r.id), i + 1])) : new Map()
  const posicoesSem = (q: readonly number[] | undefined): Map<string, { r: number; c: number }> => {
    if (!q?.length) return new Map()
    const qc = centrar(q, media)
    return new Map(
      fichas
        .map((f) => ({ nome: f.nome, c: cos(qc, centrados.get(f.nome)) }))
        .sort((a, b) => b.c - a.c || a.nome.localeCompare(b.nome))
        .map((x, i) => [x.nome, { r: i + 1, c: x.c }])
    )
  }
  const inv = (r: number | undefined): number => (r ? 1 / (RRF_K + r) : 0)
  return {
    fichas,
    candidatas(e, q, n = 8) {
      const wc = e.conversa?.trim() ? (o.pesoConversa ?? 0.6) : 0
      const wa = e.arquivos?.length ? (o.pesoArquivos ?? 0.5) : 0
      const lexP = posicoesLex(e.pedido)
      const lexC = wc ? posicoesLex(e.conversa!) : new Map<string, number>()
      const lexA = wa ? posicoesLex(textoDosArquivos(e.arquivos!)) : new Map<string, number>()
      const semP = posicoesSem(q.pedido)
      const semC = wc ? posicoesSem(q.conversa) : new Map<string, { r: number; c: number }>()
      const contexto = `${e.pedido}\n${e.conversa ?? ''}`
      return fichas
        .map((f) => {
          const sp = semP.get(f.nome)
          const rrf =
            (1 - wc) * (0.5 * inv(sp?.r) + 0.5 * inv(lexP.get(f.nome))) +
            wc * (0.5 * inv(semC.get(f.nome)?.r) + 0.5 * inv(lexC.get(f.nome))) +
            wa * inv(lexA.get(f.nome))
          return { nome: f.nome, cos: sp?.c ?? 0, rrf, rSem: sp?.r ?? 0, rLex: lexP.get(f.nome) ?? 0, regra: f.regras.some((r) => regraBate(r, contexto)) }
        })
        .sort((a, b) => b.rrf - a.rrf || a.nome.localeCompare(b.nome))
        .slice(0, n)
    }
  }
}
