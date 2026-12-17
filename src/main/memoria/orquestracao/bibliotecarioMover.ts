/**
 * Cada memória mora em `<tema>/<nível>/<nome>.md` (pedido do usuário, 15/12/2026 — substitui a
 * "árvore para ler" da P56, que juntava as memórias de um nível num arquivo só). O bibliotecário
 * MUDA o arquivo de pasta: cria no lugar novo e, só depois de a nova existir, aposenta a antiga
 * (o serviço de memória não tem "mover"; nada se perde no meio). Os links do cabeçalho
 * (contradiz/relacionadas/substitui) das outras memórias passam a apontar para o caminho novo.
 *
 * Só muda de pasta quem já tem data no cabeçalho: sem ela o nível sairia "longo" por falta de
 * data e trocaria de novo assim que a data fosse escrita.
 */
import type { MemoryEntry } from '../../persistence/types'
import type { MemoryProposeInput } from '../../memory/memoryModel'
import { comCampos, lerCampos } from '../cabecalho'
import { CATALOGO_TEMAS, type FichaMemoria, type Nivel } from './fichas'

export const PASTA_NIVEL: Record<Nivel, string> = {
  fast: 'rapidas',
  curto: 'curto-prazo',
  medio: 'medio-prazo',
  longo: 'longo-prazo',
  observacao: 'observacoes'
}
/** Teto por passada (cada mudança são 2 gravações no banco); o resto vai nas próximas, 1 min depois. */
export const MAX_MUDANCAS = 40
const AGENTE = 'bibliotecario'
const LINKS = ['contradiz', 'relacionadas', 'substitui'] as const

export interface Mudanca {
  de: string
  para: string
}

const slug = (t: string): string =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** Para onde cada memória vai (só as que estão fora do lugar). Determinístico. */
export function planejarMudancas(fichas: readonly FichaMemoria[], corpos: ReadonlyMap<string, string>): Mudanca[] {
  const out: Mudanca[] = []
  // A ficha vem do disco (`2D/x.md`), o banco pode ter `2d/x.md`: no Windows é o mesmo arquivo.
  // Comparar exato deixava 131 memórias do 2D fora do lugar para sempre (17/12).
  const doBanco = new Map([...corpos.keys()].map((k) => [k.toLowerCase(), k]))
  for (const f of fichas) {
    const id = doBanco.get(f.id.toLowerCase())
    const corpo = id === undefined ? undefined : corpos.get(id)
    if (id === undefined || corpo === undefined || id === CATALOGO_TEMAS) continue
    const c = lerCampos(corpo)
    if (f.nivel !== 'observacao' && (!c.criada || !c.modificada)) continue
    const nome = slug(id.split('/').at(-1)!.replace(/\.md$/i, '')) || 'memoria'
    const para = `${slug(f.tema) || 'geral'}/${PASTA_NIVEL[f.nivel]}/${nome}.md`
    if (para.toLowerCase() !== id.toLowerCase()) out.push({ de: id, para })
  }
  return out.sort((a, b) => a.de.localeCompare(b.de))
}

/** O caminho, ou `nome-2.md`, `nome-3.md`… se já houver entrada (ativa ou aposentada) nele. */
export function caminhoLivre(para: string, ocupados: ReadonlySet<string>): string | null {
  if (!ocupados.has(para.toLowerCase())) return para
  const base = para.replace(/\.md$/i, '')
  for (let i = 2; i <= 50; i++) if (!ocupados.has(`${base}-${i}.md`.toLowerCase())) return `${base}-${i}.md`
  return null
}

type Entrada = Pick<MemoryEntry, 'relPath' | 'title' | 'hook' | 'body' | 'revision' | 'status'> & Partial<Pick<MemoryEntry, 'scope' | 'projectCwd' | 'domain'>>

export interface PortaMover {
  propose(input: MemoryProposeInput): Promise<unknown>
  applyPending(): Promise<unknown>
  listEntries(q?: { status?: 'active' | 'retired' }): Promise<Entrada[]>
}

export interface ResultadoMover {
  feitas: Mudanca[]
  falhas: number
  /** Ficaram para a próxima passada (teto). */
  pendentes: number
}

export async function aplicarMudancas(
  mudancas: readonly Mudanca[],
  porta: PortaMover,
  sanitize: (i: MemoryProposeInput) => Promise<MemoryProposeInput>,
  max = MAX_MUDANCAS
): Promise<ResultadoMover> {
  if (!mudancas.length) return { feitas: [], falhas: 0, pendentes: 0 }
  const base = { proposedBy: AGENTE, originAgent: AGENTE }
  const todas = await porta.listEntries()
  const ocupados = new Set(todas.map((e) => e.relPath.toLowerCase()))
  const ativas = new Map(todas.filter((e) => e.status === 'active').map((e) => [e.relPath, e]))
  const ativaEm = new Map([...ativas.values()].map((e) => [e.relPath.toLowerCase(), e]))
  const lote: Array<Mudanca & { e: Entrada; criar: boolean }> = []
  let falhas = 0
  for (const m of mudancas) {
    if (lote.length >= max) break
    const e = ativas.get(m.de)
    if (!e) continue
    // A cópia já está lá (uma passada anterior criou e não conseguiu aposentar a antiga): só aposenta.
    if (ativaEm.get(m.para.toLowerCase())?.body === e.body) {
      lote.push({ ...m, e, criar: false })
      continue
    }
    const para = caminhoLivre(m.para, ocupados)
    if (!para) continue
    ocupados.add(para.toLowerCase())
    lote.push({ de: m.de, para, e, criar: true })
  }
  for (const l of lote.filter((x) => x.criar)) {
    try {
      const { e } = l
      await porta.propose(await sanitize({ op: 'create', relPath: l.para, title: e.title, hook: e.hook, body: e.body, ...(e.scope ? { scope: e.scope } : {}), projectCwd: e.projectCwd ?? null, domain: e.domain ?? null, ...base }))
    } catch {
      falhas++
    }
  }
  if (lote.some((x) => x.criar)) await porta.applyPending()
  // A antiga só sai depois de a nova existir.
  const agora = new Set((await porta.listEntries({ status: 'active' })).map((e) => e.relPath))
  const feitas = lote.filter((l) => agora.has(l.para))
  falhas += lote.length - feitas.length
  for (const f of feitas) {
    try {
      await porta.propose({ op: 'retire', relPath: f.de, expectedRevision: f.e.revision, ...base })
    } catch {
      falhas++
    }
  }
  if (feitas.length) {
    await porta.applyPending()
    falhas += await atualizarLinks(new Map(feitas.map((f) => [f.de, f.para])), porta, sanitize)
  }
  return { feitas: feitas.map(({ de, para }) => ({ de, para })), falhas, pendentes: Math.max(0, mudancas.length - lote.length) }
}

/** Troca, no cabeçalho das memórias ativas, os caminhos antigos pelos novos. Devolve as falhas. */
async function atualizarLinks(mapa: ReadonlyMap<string, string>, porta: PortaMover, sanitize: (i: MemoryProposeInput) => Promise<MemoryProposeInput>): Promise<number> {
  let falhas = 0
  let gravou = false
  for (const e of await porta.listEntries({ status: 'active' })) {
    const campos = lerCampos(e.body)
    const novos: Partial<Record<(typeof LINKS)[number], string[]>> = {}
    for (const k of LINKS) if (campos[k]?.some((p) => mapa.has(p))) novos[k] = campos[k]!.map((p) => mapa.get(p) ?? p)
    if (!Object.keys(novos).length) continue
    try {
      await porta.propose(await sanitize({ op: 'update', relPath: e.relPath, title: e.title, hook: e.hook, body: comCampos(e.body, novos), expectedRevision: e.revision, proposedBy: AGENTE, originAgent: AGENTE }))
      gravou = true
    } catch {
      falhas++
    }
  }
  if (gravou) await porta.applyPending()
  return falhas
}
