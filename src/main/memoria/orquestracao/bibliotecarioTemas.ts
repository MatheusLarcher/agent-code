/**
 * 1ª passada do bibliotecário (spec §7, checklist E2/E4, P23): pôr cada memória SOLTA no
 * tema certo. Daqui só saem decisões; quem grava é `aplicarPassada` (com `gravarTemas`).
 *
 * Mecânico primeiro (D6): compara a memória com o perfil de sentido de cada tema e só move
 * com vitória clara (nota mínima e folga sobre o 2º). Quem não tem tema claro fica em
 * `geral` — e é o que vale para tudo (idioma, jeito de responder) que deve ficar lá (D33).
 * Louvain (com semente fixa: mesma entrada → mesma saída) aponta grupos de soltas que
 * podem virar um tema novo.
 */
import louvain from 'graphology-communities-louvain'
import type Graph from 'graphology'
import { TEMA_GERAL, type FichaMemoria } from './fichas'
import { media, type Sentido } from './sentido'
import { montarCatalogo, normalizarTermo } from './catalogo'

export interface SugestaoTema {
  id: string
  de: string
  /** Tema sugerido; null = fica onde está (sem vitória clara). */
  para: string | null
  nota: number
  segundo: { tema: string; nota: number } | null
}

export interface OpcoesBibliotecario {
  /** Cosseno mínimo com o perfil do tema (padrão 0,40). */
  corte?: number
  /** Vantagem mínima sobre o 2º tema (padrão 0,04). */
  folga?: number
  /** Pastas genéricas demais para serem tema (ex.: "projetos"): suas memórias também são avaliadas. */
  pastasGenericas?: readonly string[]
  /** Mínimo de memórias para um tema servir de destino (padrão 2). */
  minimoPorTema?: number
}

/** Quem precisa de tema: soltas (geral) e as de pasta genérica — nunca as com `tema:` declarado. */
export function precisaDeTema(f: FichaMemoria, genericas: ReadonlySet<string>): boolean {
  return !f.temaDeclarado && (f.tema === TEMA_GERAL || genericas.has(f.tema))
}

export interface OpcoesTemas extends OpcoesBibliotecario {
  /** 'media': perfil = média de todas as memórias do tema. 'nucleo': só as do miolo (tira as que caíram ali por engano). */
  estrategia?: 'media' | 'nucleo'
  /** Soma a busca por palavras na ficha de cada tema (nome + títulos + resumos do miolo). */
  palavras?: boolean
  /** Só troca quando sentido e palavras apontam o MESMO tema (precisão acima de cobertura). */
  exigirAcordo?: boolean
  /**
   * Corte RELATIVO, que vale para qualquer modelo de sentido (P55): o 1º tema precisa se destacar
   * dos outros temas daquela memória em `zMin` desvios, e do 2º em `folgaZ` desvios. Substitui
   * corte/folga absolutos (feitos para o MiniLM; no e5 tudo fica acima de 0,8).
   */
  zMin?: number
  folgaZ?: number
  /**
   * z do 1º contra a média e o desvio dos OUTROS temas (sem ele). Com o z comum, o máximo é
   * √(N−1): com 3 temas ou menos nunca passava de 1,41 e nada trocava.
   */
  zContraOutros?: boolean
  /** Palavras de cada tema, do catálogo do usuário (D64): ganham do sentido. */
  palavrasPorTema?: ReadonlyMap<string, readonly string[]>
}

/** Lê o catálogo de temas: linhas `- tema: palavra, palavra`. Linha fora do formato é ignorada. */
export function lerCatalogoTemas(texto: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const linha of texto.split('\n')) {
    const m = /^\s*[-*]\s*([\w.-]+)\s*:\s*(.+)$/u.exec(linha)
    if (!m) continue
    const palavras = m[2].split(',').map((p) => normalizarTermo(p.trim())).filter((p) => p.length >= 3)
    // O tema conta como existente mesmo sem palavra válida (`- 2d: 2d`, `- ui: ui`): antes ficava de
    // fora, o bibliotecário achava que faltava e reescrevia a linha a cada passada (300× no PC do Matheus).
    out.set(m[1].toLowerCase(), [...(out.get(m[1].toLowerCase()) ?? []), ...palavras])
  }
  return out
}

/** Cabeçalho do catálogo quando o bibliotecário o cria (D67: o catálogo TEM que existir). */
export const CATALOGO_INICIO = `---
name: temas
description: Catálogo de temas do bibliotecário — as palavras de cada assunto
metadata:
  type: reference
---
# Catálogo de temas

Uma linha por tema: \`- tema: palavra, palavra\`. Pode editar à vontade: o bibliotecário só
ACRESCENTA temas novos e nunca muda uma linha que já existe.
`

/** Tira as linhas de tema repetidas (idênticas, a 1ª fica) que as versões antigas gravaram. */
export function semLinhasRepetidas(texto: string): string {
  const vistas = new Set<string>()
  return texto
    .split('\n')
    .filter((linha) => {
      if (!/^\s*[-*]\s*[\w.-]+\s*:/u.test(linha)) return true
      const k = linha.trim().toLowerCase()
      if (vistas.has(k)) return false
      vistas.add(k)
      return true
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
}

/**
 * O catálogo com os temas que ainda não estão nele (D61/D67): cada tema do acervo (fora `geral`,
 * pastas genéricas e temas com menos de 2 memórias COM termos) ganha uma linha com o nome e os termos mais
 * frequentes das memórias dele. Linhas existentes não mudam. `null` = nada a acrescentar.
 */
export function catalogoAtualizado(atual: string | null, fichas: readonly FichaMemoria[], genericas: ReadonlySet<string>): string | null {
  const ja = lerCatalogoTemas(atual ?? '')
  const porTema = new Map<string, FichaMemoria[]>()
  // Só memória com termos (layout novo): sem eles a linha sairia só com o nome do tema.
  for (const f of fichas) if (f.tema !== TEMA_GERAL && !genericas.has(f.tema) && !f.sempre && f.termos.length) porTema.set(f.tema, [...(porTema.get(f.tema) ?? []), f])
  // Palavra do tema = termo que aparece em 2 memórias dele ou mais e em nenhuma de outro tema
  // (sem isso entravam hashes de commit e números soltos, e uma palavra genérica puxava memória).
  const temasDoTermo = new Map<string, Set<string>>()
  const contagem = new Map<string, Map<string, { termo: string; n: number }>>()
  for (const [tema, fs] of porTema) {
    const m = new Map<string, { termo: string; n: number }>()
    for (const f of fs) for (const termo of new Set(f.termos.map((x) => x.replace(/[,\n]/g, ' ').trim()).filter((x) => x.length >= 3 && !/\d{3,}|[0-9a-f]{7,}/i.test(x)))) {
      const k = normalizarTermo(termo)
      m.set(k, { termo: m.get(k)?.termo ?? termo, n: (m.get(k)?.n ?? 0) + 1 })
      temasDoTermo.set(k, new Set([...(temasDoTermo.get(k) ?? []), tema]))
    }
    contagem.set(tema, m)
  }
  const linhas: string[] = []
  for (const [tema, fs] of [...porTema].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (fs.length < 2 || ja.has(tema.toLowerCase()) || !/^[\w.-]+$/.test(tema)) continue
    const proprias = [...contagem.get(tema)!]
      .filter(([k, v]) => v.n >= 2 && temasDoTermo.get(k)!.size === 1 && k !== normalizarTermo(tema))
      .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([, v]) => v.termo)
    // Só o próprio nome não ajuda a achar memória: o tema espera ter palavras dele.
    if (!proprias.length) continue
    linhas.push(`- ${tema}: ${[tema, ...proprias].join(', ')}`)
  }
  const limpo = atual === null ? null : semLinhasRepetidas(atual)
  if (!linhas.length && atual !== null && limpo === atual) return null
  const base = limpo ?? CATALOGO_INICIO
  return `${base.replace(/\s*$/, '\n')}${linhas.length ? `\n${linhas.join('\n')}\n` : ''}`
}

/** Quantas palavras DIFERENTES de cada tema do catálogo aparecem na memória (nome do arquivo + texto). */
export function acertosDoCatalogo(f: FichaMemoria, catalogo: ReadonlyMap<string, readonly string[]>): Map<string, number> {
  const arquivo = f.id.slice(f.id.lastIndexOf('/') + 1).replace(/\.md$/, '').replace(/[-_]/g, ' ')
  const texto = ` ${normalizarTermo(`${arquivo} ${f.titulo} ${f.gancho} ${f.texto}`).replace(/[^a-z0-9]+/g, ' ')} `
  const out = new Map<string, number>()
  for (const [tema, palavras] of catalogo) {
    const n = palavras.filter((p) => texto.includes(` ${p.replace(/[^a-z0-9]+/g, ' ').trim()} `)).length
    if (n) out.set(tema, n)
  }
  return out
}

/**
 * Tema pelo catálogo, só quando não há dúvida: um tema só aparece, com pelo menos `minimo`
 * palavras diferentes. Duas palavras de temas diferentes = não decide.
 */
export function temaPeloCatalogo(f: FichaMemoria, catalogo: ReadonlyMap<string, readonly string[]>, minimo = 1): string | null {
  const a = [...acertosDoCatalogo(f, catalogo)]
  return a.length === 1 && a[0][1] >= minimo ? a[0][0] : null
}

/**
 * O tema de cada memória que precisa de um. Sem IA. Com `exigirAcordo`, só devolve `para` quando
 * tem certeza — é o modo em que o bibliotecário pode gravar sozinho.
 */
export function decidirTemas(fichas: readonly FichaMemoria[], sentido: Sentido, o: OpcoesTemas = {}): SugestaoTema[] {
  const genericas = new Set(o.pastasGenericas ?? [])
  const firmes = fichas.filter((f) => !precisaDeTema(f, genericas) && f.tema !== TEMA_GERAL)
  const membros = new Map<string, FichaMemoria[]>()
  for (const f of firmes) membros.set(f.tema, [...(membros.get(f.tema) ?? []), f])
  const destinos = [...membros].filter(([, fs]) => fs.length >= (o.minimoPorTema ?? 2)).map(([t]) => t).sort()
  const perfil = new Map<string, readonly number[] | undefined>()
  const miolo: FichaMemoria[] = []
  for (const t of destinos) {
    const fs = membros.get(t)!
    if (o.estrategia !== 'nucleo') {
      perfil.set(t, sentido.perfil(t))
      miolo.push(...fs)
      continue
    }
    const c = media(fs.map((f) => sentido.vetor(f.id) ?? []))
    const notas = fs.map((f) => ({ f, n: sentido.cos(sentido.vetor(f.id), c) })).sort((a, b) => b.n - a.n)
    const fica = notas.slice(0, Math.max(2, Math.ceil(notas.length / 2))).map((x) => x.f)
    perfil.set(t, media(fica.map((f) => sentido.vetor(f.id) ?? [])))
    miolo.push(...fica)
  }
  const fichasDosTemas = o.palavras ? montarCatalogo(miolo) : null
  const ehDestino = new Set(destinos)
  const out: SugestaoTema[] = []
  for (const f of fichas) {
    if (!precisaDeTema(f, genericas)) continue
    const v = sentido.vetor(f.id)
    const notas = destinos
      .map((tema) => ({ tema, nota: sentido.cos(v, perfil.get(tema)) }))
      .sort((a, b) => b.nota - a.nota || a.tema.localeCompare(b.tema))
    const [primeiro, segundo] = notas
    let para: string | null
    if (o.zMin !== undefined) {
      const ref = o.zContraOutros ? notas.slice(1) : notas
      const m = ref.reduce((a, x) => a + x.nota, 0) / Math.max(1, ref.length)
      const dp = Math.max(0.01, Math.sqrt(ref.reduce((a, x) => a + (x.nota - m) ** 2, 0) / Math.max(1, ref.length)))
      para = !!primeiro && (primeiro.nota - m) / dp >= o.zMin && (primeiro.nota - (segundo?.nota ?? m)) / dp >= (o.folgaZ ?? 0.5) ? primeiro.tema : null
    } else {
      para = !!primeiro && primeiro.nota >= (o.corte ?? 0.4) && primeiro.nota - (segundo?.nota ?? 0) >= (o.folga ?? 0.04) ? primeiro.tema : null
    }
    if (fichasDosTemas) {
      const lex = fichasDosTemas.buscarTemas(`${f.titulo} ${f.gancho} ${f.texto}`.slice(0, 2000)).filter((l) => ehDestino.has(l.id))
      const lexTopo = lex[0] && lex[0].nota >= 1.5 * (lex[1]?.nota ?? 0) ? lex[0].id : null
      if (o.exigirAcordo) para = para && lexTopo === para ? para : null
      else if (!para && lexTopo && primeiro?.tema === lexTopo) para = lexTopo
    }
    // O catálogo do usuário ganha do sentido: é regra dita por ele (D64).
    // Uma palavra só pode ser acaso ("receita ao Instituto" numa memória do brotAi): precisa de 2
    // palavras diferentes, ou de 1 com o sentido JÁ decidido (com certeza) pelo mesmo tema.
    const peloCatalogo = o.palavrasPorTema ? temaPeloCatalogo(f, o.palavrasPorTema) : null
    if (peloCatalogo && (temaPeloCatalogo(f, o.palavrasPorTema!, 2) || para === peloCatalogo)) para = peloCatalogo
    out.push({ id: f.id, de: f.tema, para, nota: primeiro?.nota ?? 0, segundo: segundo ?? null })
  }
  // Memória sem `tema:` numa pasta de OUTRO assunto (D61: pertence ao assunto, não à pasta): só
  // pelo catálogo e com 2 palavras diferentes ou mais, e nenhuma do tema da pasta.
  if (o.palavrasPorTema) {
    for (const f of fichas) {
      if (precisaDeTema(f, genericas) || f.temaDeclarado || f.tema === TEMA_GERAL) continue
      const a = acertosDoCatalogo(f, o.palavrasPorTema)
      const para = temaPeloCatalogo(f, o.palavrasPorTema, 2)
      if (para && para !== f.tema && !a.has(f.tema)) out.push({ id: f.id, de: f.tema, para, nota: 1, segundo: null })
    }
  }
  return out
}

/** O modo antigo (corte absoluto 0,40, feito para o MiniLM): só sugestão, para o relatório. */
export function sugerirTemas(fichas: readonly FichaMemoria[], sentido: Sentido, o: OpcoesBibliotecario = {}): SugestaoTema[] {
  return decidirTemas(fichas, sentido, o)
}

/**
 * Modelo de sentido e regra com que o bibliotecário GRAVA o tema sozinho (D63). Medido em 28/11
 * (scripts/arvore/medir-temas.ts): nas 68 memórias reais, escondendo o tema de cada uma, 22 trocas
 * e 22 certas (a regra antiga: 37 trocas, 28 certas); no acervo caótico, 65% (s7) e 63% (s11) — os
 * erros lá são quase todos "ruído" que tem assunto (ex.: "usar índices no Postgres" → devops). Sem
 * certeza, não troca: a memória fica onde está e vai para o relatório.
 */
export const MODELO_TEMAS = 'Xenova/multilingual-e5-small'
// shortcut: com N temas o z máximo é √(N−1); com 3 temas ou menos nunca chega a 1,5 e nada troca
// sozinho (só relatório). Se aparecer acervo assim, medir z contra os OUTROS temas.
export const REGRA_GRAVAR_TEMAS: OpcoesTemas = { estrategia: 'media', palavras: true, exigirAcordo: true, zContraOutros: true, zMin: 2, folgaZ: 1 }

/** As fichas como ficariam com as sugestões aplicadas (simulação, em memória). */
export function aplicarSugestoes(fichas: readonly FichaMemoria[], sugestoes: readonly SugestaoTema[]): FichaMemoria[] {
  const para = new Map(sugestoes.filter((s) => s.para).map((s) => [s.id, s.para!]))
  return fichas.map((f) => (para.has(f.id) ? { ...f, tema: para.get(f.id)! } : f))
}

/** Gerador pseudoaleatório com semente (mulberry32): o Louvain fica determinístico. */
function rngComSemente(semente: number): () => number {
  let a = semente >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Grupos de memórias que continuaram sem tema e estão ligadas entre si (Louvain sobre o
 * grafo de memórias): candidatos a tema novo. Só grupos com pelo menos `minimo` memórias.
 */
export function gruposSemTema(grafoMemorias: Graph, semTema: ReadonlySet<string>, minimo = 3): string[][] {
  const sub = grafoMemorias.copy()
  sub.forEachNode((n) => {
    if (!semTema.has(n)) sub.dropNode(n)
  })
  if (sub.order === 0 || sub.size === 0) return []
  const comunidade = louvain(sub, { rng: rngComSemente(42), getEdgeWeight: 'peso' })
  const grupos = new Map<number, string[]>()
  for (const [n, c] of Object.entries(comunidade)) grupos.set(c, [...(grupos.get(c) ?? []), n])
  return [...grupos.values()].filter((g) => g.length >= minimo).map((g) => g.sort()).sort((a, b) => b.length - a.length)
}
