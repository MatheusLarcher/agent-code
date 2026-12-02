/**
 * Histórico do Skillado: os pedidos do usuário em que o agente usou uma skill, para responder "pedidos
 * parecidos com este usaram quais skills?". Vira dica no prompt do modelo (o modelo decide; a conta não).
 *
 * Medido em 01/12 (docs/SKILLADO-ESTUDO.md): dado que o pedido usa uma skill, os 10 vizinhos entre os
 * pedidos com skill de OUTRAS conversas acertam a skill em 1º em 33% e entre as 3 em 58% (o chute "a mais
 * usada": 19% e 46%). Decidir sozinha "precisa de skill?" a conta não consegue: só 5% dos pedidos usam.
 *
 * Fontes: as conversas do Claude Code deste PC (~/.claude/projects) e o registro do próprio Skillado
 * (`decidiu` seguido de `usou` na mesma conversa). Só pedidos com skill: são poucos (~150), os vetores
 * saem em segundos, em lotes, sem segurar o app.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { EmbedFn } from '../memoryRanker'

export interface ExemploSkill {
  pedido: string
  skills: string[]
  /** De onde veio (arquivo da conversa ou convId): o vizinho da mesma conversa não conta. */
  fonte: string
}

const ehPedidoReal = (t: string): boolean =>
  !!t && !t.startsWith('<') && !t.startsWith('[Request interrupted') && !t.includes('This session is being continued')

/** Os pedidos com skill de UMA conversa do Claude Code (a mesma regra de scripts/skillado/extrair.mjs). */
export function exemplosDoTexto(texto: string, fonte: string): ExemploSkill[] {
  // Atalho barato: conversa sem nenhuma skill nem é lida linha a linha.
  if (!texto.includes('"name":"Skill"')) return []
  const out: ExemploSkill[] = []
  let atual: ExemploSkill | null = null
  const fecha = (): void => {
    if (atual?.skills.length) out.push({ ...atual, skills: [...new Set(atual.skills)] })
    atual = null
  }
  for (const linha of texto.split('\n')) {
    if (!linha) continue
    let e: { type?: string; isMeta?: boolean; message?: { content?: unknown } }
    try {
      e = JSON.parse(linha)
    } catch {
      continue
    }
    const c = e.message?.content
    if (e.type === 'user' && !e.isMeta) {
      const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : ''
      if (!ehPedidoReal(t)) continue
      fecha()
      atual = { pedido: t.slice(0, 800), skills: [], fonte }
    } else if (e.type === 'assistant' && Array.isArray(c) && atual) {
      for (const b of c) if (b?.type === 'tool_use' && b.name === 'Skill' && typeof b.input?.skill === 'string') (atual as ExemploSkill).skills.push(b.input.skill.split(':').pop())
    }
  }
  fecha()
  return out
}

type IndiceArquivos = Record<string, { mtimeMs: number; size: number; exemplos: ExemploSkill[] }>

/**
 * Os pedidos com skill das conversas do Claude Code, com índice em arquivo: são ~2 GB de conversas, então
 * só a primeira vez lê tudo (em segundo plano, com pausas); depois, só as conversas novas ou mudadas.
 */
export async function exemplosDoClaudeCode(base: string, arquivoIndice: string): Promise<ExemploSkill[]> {
  let indice: IndiceArquivos = {}
  try {
    indice = JSON.parse(await readFile(arquivoIndice, 'utf8')) as IndiceArquivos
  } catch {
    // primeira vez
  }
  const novo: IndiceArquivos = {}
  let lidos = 0
  const andar = async (d: string): Promise<void> => {
    let itens: string[]
    try {
      itens = await readdir(d)
    } catch {
      return
    }
    for (const n of itens) {
      const p = join(d, n)
      let st
      try {
        st = await stat(p)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (n !== 'subagents') await andar(p)
        continue
      }
      if (!n.endsWith('.jsonl')) continue
      const velho = indice[p]
      if (velho && velho.mtimeMs === st.mtimeMs && velho.size === st.size) {
        novo[p] = velho
        continue
      }
      try {
        novo[p] = { mtimeMs: st.mtimeMs, size: st.size, exemplos: exemplosDoTexto(await readFile(p, 'utf8'), p) }
      } catch {
        continue
      }
      if (++lidos % 20 === 0) await new Promise((r) => setTimeout(r, 10))
    }
  }
  if (existsSync(base)) await andar(base)
  if (lidos) {
    try {
      await mkdir(dirname(arquivoIndice), { recursive: true })
      await writeFile(arquivoIndice, JSON.stringify(novo))
    } catch {
      // sem índice, a próxima abertura lê de novo
    }
  }
  return Object.values(novo).flatMap((a) => a.exemplos)
}

/** Os pedidos com skill do registro do Skillado: cada `decidiu` com os `usou` que vieram depois na mesma conversa. */
export function exemplosDoRegistro(arquivo: string): ExemploSkill[] {
  if (!existsSync(arquivo)) return []
  const ultimo = new Map<string, ExemploSkill>()
  const out: ExemploSkill[] = []
  for (const linha of readFileSync(arquivo, 'utf8').split('\n')) {
    let r: { tipo?: string; convId?: string; pedido?: string; skill?: string }
    try {
      r = JSON.parse(linha)
    } catch {
      continue
    }
    if (!r.convId) continue
    if (r.tipo === 'decidiu' && r.pedido) {
      const e = { pedido: r.pedido.slice(0, 800), skills: [], fonte: r.convId }
      ultimo.set(r.convId, e)
      out.push(e)
    } else if (r.tipo === 'usou' && r.skill) ultimo.get(r.convId)?.skills.push(r.skill)
  }
  return out.filter((e) => e.skills.length).map((e) => ({ ...e, skills: [...new Set(e.skills)] }))
}

export interface Vizinha {
  skill: string
  /** Soma das semelhanças dos vizinhos que usaram a skill. */
  votos: number
  /** Em quantos dos vizinhos ela aparece. */
  vezes: number
}

const dot = (a: readonly number[], b: readonly number[]): number => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export class HistoricoSkills {
  private exemplos: ExemploSkill[] = []
  private vetores: number[][] = []
  private pronto: Promise<void> | null = null

  constructor(
    private readonly embed: EmbedFn,
    private readonly fontes: () => Promise<ExemploSkill[]>
  ) {}

  /** Monta (uma vez) os vetores, em lotes pequenos com pausa: o app não trava. */
  preparar(): Promise<void> {
    this.pronto ??= (async () => {
      const exemplos = (await this.fontes()).filter((e) => e.pedido.trim())
      const vetores: number[][] = []
      for (let i = 0; i < exemplos.length; i += 16) {
        vetores.push(...(await this.embed(exemplos.slice(i, i + 16).map((e) => `query: ${e.pedido}`))))
        await new Promise((r) => setTimeout(r, 30))
      }
      this.exemplos = exemplos
      this.vetores = vetores
    })().catch(() => {
      this.pronto = null
    })
    return this.pronto ?? Promise.resolve()
  }

  get tamanho(): number {
    return this.exemplos.length
  }

  /** Acrescenta um exemplo novo (o agente usou skill nesta conversa) sem refazer tudo. */
  async acrescentar(e: ExemploSkill): Promise<void> {
    if (!e.skills.length || !e.pedido.trim()) return
    const [v] = await this.embed([`query: ${e.pedido.slice(0, 800)}`])
    if (v) {
      this.exemplos.push(e)
      this.vetores.push(v)
    }
  }

  /** Dica para o pedido: as skills dos vizinhos. Sem esperar o preparo (ainda não pronto → []). */
  async dicas(pedido: string, k = 10): Promise<Vizinha[]> {
    return (await this.consultar(pedido, k)).vizinhas
  }

  /**
   * As vizinhas e `topo`, a maior semelhança com um pedido antigo que usou skill (null = sem histórico
   * ainda). Pedido que não parece com nenhum que usou skill quase nunca precisa de uma: é o "calado"
   * da cascata do Skillado (docs/SKILLADO-ESTUDO.md).
   */
  async consultar(pedido: string, k = 10): Promise<{ vizinhas: Vizinha[]; topo: number | null }> {
    void this.preparar()
    if (!this.vetores.length || !pedido.trim()) return { vizinhas: [], topo: null }
    const [q] = await this.embed([`query: ${pedido.slice(0, 800)}`])
    if (!q) return { vizinhas: [], topo: null }
    const topo = this.vetores.reduce((m, v) => Math.max(m, dot(q, v)), -1)
    return { vizinhas: this.vizinhas(q, k), topo }
  }

  /** As skills dos k pedidos mais parecidos (de outras conversas), mais votada primeiro. */
  vizinhas(q: readonly number[], k = 10, excluirFonte?: string): Vizinha[] {
    const sims: Array<[number, number]> = []
    this.vetores.forEach((v, i) => {
      if (excluirFonte && this.exemplos[i].fonte === excluirFonte) return
      sims.push([dot(q, v), i])
    })
    sims.sort((a, b) => b[0] - a[0])
    const votos = new Map<string, Vizinha>()
    for (const [s, i] of sims.slice(0, k)) {
      const e = this.exemplos[i]
      for (const skill of e.skills) {
        const atual = votos.get(skill) ?? { skill, votos: 0, vezes: 0 }
        atual.votos += Math.max(0, s) / e.skills.length
        atual.vezes += 1
        votos.set(skill, atual)
      }
    }
    return [...votos.values()].sort((a, b) => b.votos - a.votos || a.skill.localeCompare(b.skill))
  }
}
