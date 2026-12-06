/**
 * Skillado da conversa: a cada mensagem, decide (roteador.ts) quais skills indicar ao agente e, com
 * certeza, carrega o SKILL.md da central junto do pedido. Uma instância por sessão de agente.
 *
 * - Fichas: as skills achadas nas pastas (SessionSkillCatalog) + as regras do usuário ("assunto →
 *   `skill`") do CLAUDE.md/AGENTS.md global e do projeto.
 * - Histórico (historico.ts): as skills que pedidos parecidos do usuário usaram — dica ao modelo.
 * - Arquivos: os caminhos que o agente mexeu nesta conversa (Read/Edit/Write) — um .tsx diz "React".
 * - Fixadas: o usuário clicou numa recomendada no painel → vai inteira na próxima mensagem.
 * - Skill já carregada nesta conversa não vai de novo: o texto dela já está no histórico.
 * Cada etapa vira um passo para a tela (o processo de escolha, como a árvore das memórias).
 * Nunca lança: sem decisão, a mensagem segue sem o bloco do Skillado.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PassoSkillado } from '../../shared/skillado'
import type { DiscoveredSkill } from '../skillDiscovery'
import type { HistoricoSkills } from './historico'
import { registrarDecisao } from '../decisoes/registroDecisoes'
import type { UsoTokens } from '../memorySelectionHaiku'
import { frasesQuando, regraBate, regrasDoUsuario, type EntradaSkillado, type FichaSkill } from './indice'
import { lerDecisao, promptPedido, promptSistema, SKILLADO_MODELO, type DecisaoSkillado } from './roteador'

/** Teto do SKILL.md carregado no pedido (o resto o agente lê pela ferramenta Skill). */
export const SKILLADO_MAX_CARREGADA = 4_000
const MAX_ARQUIVOS = 12

/** Mesmo formato do evento da tela (shared/skillado.ts). */
export interface EventoSkillado {
  convId: string
  estado: 'pensando' | 'pronto' | 'erro'
  indicar: string[]
  carregar: string | null
  /** O SKILL.md foi mesmo junto (a trava deixou); false = só "teria carregado" (observação). */
  carregou: boolean
  /** As que o usuário ligou no painel e vão inteiras na próxima mensagem. */
  fixadas: string[]
  /** As que já estão na conversa (carregadas ou abertas pelo agente): não precisam de "ligar". */
  naConversa: string[]
  motivo: string
  ms: number
  passos: PassoSkillado[]
}

export interface SkilladoDeps {
  convId: string
  cwd: string
  skills: () => readonly DiscoveredSkill[]
  /** Pergunta ao modelo pequeno: (sistema, pedido) → texto da resposta, ou null. */
  /** `uso` recebe os tokens da chamada (vão para o registro de decisões; relatório 01/12: não eram gravados). */
  perguntar: (sistema: string, pedido: string, uso?: UsoTokens) => Promise<string | null>
  historico?: Pick<HistoricoSkills, 'consultar' | 'acrescentar'>
  aoEvento?: (e: EventoSkillado) => void
  /** Arquivos de regras do usuário (padrão: CLAUDE.md global e do projeto, AGENTS.md). */
  arquivosRegra?: string[]
  /** Uma linha do registro de uso (decisões e skills que o agente usou): o gabarito que se acumula. */
  registrar?: (linha: Record<string, unknown>) => void
  agora?: () => number
}

const arquivosDeRegra = (cwd: string): string[] =>
  [join(homedir(), '.claude', 'CLAUDE.md'), join(cwd, 'CLAUDE.md'), join(cwd, 'AGENTS.md'), join(cwd, '.claude', 'CLAUDE.md')]

/**
 * O pedido cita a skill pelo nome: "usa o frontend-design", "/ux-writing", "chame a skill brainstorm"
 * (palavra do pedido que começa igual à parte do nome, com 6+ letras, também vale). Cada parte do nome
 * ("frontend", "design") precisa aparecer.
 */
/**
 * O "calado" da cascata: o pedido fica sem skill, sem chamar o modelo, quando parece menos com os pedidos
 * que usaram skill do que a mediana dos pedidos recentes. Pela mediana, o modelo é chamado em ~metade das
 * mensagens (escolha "equilibrada" do usuário, 02/12; estudo: 24/83 contra 29/83 do modelo sempre, com
 * metade do custo). Com menos de 20 pedidos medidos desde que o app abriu, sem corte: vai sempre ao modelo.
 */
const TOPOS_MAX = 200
const TOPOS_MIN = 20
const topos: number[] = []
// ponytail: janela só na memória do processo; a cada abertura do app as 20 primeiras mensagens vão ao
// modelo. Se pesar, semear com o campo `topo` do registro de decisões.
export function lembrarTopo(t: number): void {
  topos.push(t)
  if (topos.length > TOPOS_MAX) topos.shift()
}
export function corteCalado(): number | null {
  if (topos.length < TOPOS_MIN) return null
  const ord = [...topos].sort((a, b) => a - b)
  return ord[Math.floor(ord.length / 2)]
}
/** Só para testes. */
export function zerarTopos(): void {
  topos.length = 0
}

export function citada(nome: string, pedido: string): boolean {
  const norm = (t: string): string => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const palavras = norm(pedido).match(/[a-z0-9]+/g) ?? []
  const partes = norm(nome).split(/[-_:.\s]+/).filter((p) => p.length >= 2)
  if (!partes.length) return false
  const bate = (p: string): boolean =>
    palavras.some((w) => w === p || (w.length >= 6 && p.startsWith(w)) || (p.length >= 6 && w.startsWith(p)))
  if (!partes.every(bate)) return false
  // Nome de uma palavra só (relatorios, security…) é substantivo comum: citar de passagem não é pedir a
  // skill. Exige marca explícita: /nome, `nome`, "nome" ou "skill nome".
  if (partes.length === 1) {
    const texto = norm(pedido)
    const marcada = [...texto.matchAll(/[a-z0-9]+/g)].some((m) => {
      const w = m[0]
      const casa = w === partes[0] || (w.length >= 6 && partes[0].startsWith(w)) || (partes[0].length >= 6 && w.startsWith(partes[0]))
      if (!casa) return false
      const i = m.index ?? 0
      const antes = texto.slice(Math.max(0, i - 12), i)
      return /[/`"'“‘]$/.test(antes) || /\bskills?\s+(?:de\s+|do\s+|da\s+)?$/.test(antes)
    })
    if (!marcada) return false
  }
  return true
}

function corpoSemCabecalho(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
}

/** Os Skillados vivos, por conversa: o clique no painel (fixar) acha o da conversa. */
const vivos = new Map<string, Skillado>()

export function skilladoDaConversa(convId: string): Skillado | undefined {
  return vivos.get(convId)
}

export class Skillado {
  private arquivos: string[] = []
  private carregadas = new Set<string>()
  private fixadas = new Set<string>()
  private ultimoPedido = ''
  private ultimoTurnoId: string | undefined
  private ultimoEvento: EventoSkillado | null = null
  private cache: { chave: string; fichas: FichaSkill[]; sistema: string } | null = null

  constructor(private readonly deps: SkilladoDeps) {
    vivos.set(deps.convId, this)
  }

  /** A última decisão (para a aba Memórias aberta depois dela). */
  ultimo(): EventoSkillado | null {
    return this.ultimoEvento
  }

  /** A sessão acabou: o painel não acha mais este Skillado. */
  encerrar(): void {
    if (vivos.get(this.deps.convId) === this) vivos.delete(this.deps.convId)
  }

  /** O agente usou uma ferramenta: guarda o arquivo que ela mexeu (se mexeu). */
  notarFerramenta(nome: string, input: unknown): void {
    const i = (input ?? {}) as Record<string, unknown>
    const caminho = i.file_path ?? i.path ?? i.notebook_path
    if (typeof caminho === 'string' && caminho) {
      this.arquivos = [...this.arquivos.filter((a) => a !== caminho), caminho].slice(-MAX_ARQUIVOS)
    }
    // O agente leu a skill sozinho: não precisa carregar de novo — e entra no gabarito e no histórico.
    if (nome === 'Skill' && typeof i.skill === 'string') {
      const skill = i.skill.split(':').pop()!
      this.carregadas.add(skill)
      this.registrar({ tipo: 'usou', skill })
      registrarDecisao({ tipo: 'rotulo.skill-usada', convId: this.deps.convId, turnoId: this.ultimoTurnoId, dados: { skill } })
      // O painel sabe na hora: a skill aberta pelo agente vira "na conversa" e perde o "ligar".
      if (this.ultimoEvento) this.publicar({ ...this.ultimoEvento, naConversa: [...this.carregadas] })
      if (this.ultimoPedido) void this.deps.historico?.acrescentar({ pedido: this.ultimoPedido, skills: [skill], fonte: this.deps.convId }).catch(() => undefined)
    }
  }

  /**
   * O usuário escolheu ligar uma skill (clique no painel): vai inteira junto da próxima mensagem desta
   * conversa, sem depender do modelo nem da trava. false = não é skill do catálogo.
   */
  fixar(nome: string): boolean {
    if (!this.catalogo().fichas.some((f) => f.nome === nome)) return false
    // Já está na conversa (carregada ou aberta pelo agente): não manda o manual de novo.
    if (this.carregadas.has(nome)) {
      if (this.ultimoEvento) this.publicar({ ...this.ultimoEvento, naConversa: [...this.carregadas] })
      return true
    }
    this.fixadas.add(nome)
    this.registrar({ tipo: 'fixou', skill: nome })
    registrarDecisao({ tipo: 'rotulo.skill-ligada', convId: this.deps.convId, turnoId: this.ultimoTurnoId, dados: { skill: nome } })
    if (this.ultimoEvento) this.publicar({ ...this.ultimoEvento, fixadas: [...this.fixadas], naConversa: [...this.carregadas] })
    return true
  }

  /**
   * As ligadas pelo usuário, inteiras, para a mensagem que está saindo — na hora, sem esperar a decisão
   * do modelo (que leva segundos e chegaria depois da mensagem). Cada uma vai uma vez por conversa.
   */
  consumirFixadas(): string {
    if (!this.fixadas.size) return ''
    const fichas = this.catalogo().fichas
    const partes: string[] = []
    for (const nome of this.fixadas) {
      const ficha = fichas.find((f) => f.nome === nome)
      if (!ficha?.arquivo) continue
      try {
        let corpo = corpoSemCabecalho(readFileSync(ficha.arquivo, 'utf8'))
        if (corpo.length > SKILLADO_MAX_CARREGADA) corpo = `${corpo.slice(0, SKILLADO_MAX_CARREGADA)}\n…(cortado: leia o resto com a ferramenta Skill "${nome}")`
        partes.push(`[SKILLADO: "${nome}" carregada (ligada pelo usuário) — siga este manual]\n${corpo}\n[/SKILLADO]`)
        this.carregadas.add(nome)
        this.registrar({ tipo: 'ligada-enviada', skill: nome })
      } catch {
        // arquivo sumiu
      }
    }
    this.fixadas.clear()
    if (this.ultimoEvento) this.publicar({ ...this.ultimoEvento, fixadas: [], naConversa: [...this.carregadas] })
    return partes.join('\n\n')
  }

  private publicar(e: EventoSkillado): void {
    this.ultimoEvento = e
    try {
      this.deps.aoEvento?.(e)
    } catch {
      // quem acompanha nunca derruba o envio
    }
  }

  private registrar(linha: Record<string, unknown>): void {
    try {
      this.deps.registrar?.({ em: new Date((this.deps.agora ?? Date.now)()).toISOString(), convId: this.deps.convId, ...linha })
    } catch {
      // registro é só para medir
    }
  }

  /** As fichas e o prompt de sistema, refeitos só quando uma skill ou uma regra muda. */
  private catalogo(): { fichas: FichaSkill[]; sistema: string } {
    const skills = this.deps.skills()
    const regrasArq = (this.deps.arquivosRegra ?? arquivosDeRegra(this.deps.cwd)).filter(existsSync)
    const chave = [...skills.map((s) => `${s.name}:${s.modifiedAtMs}`), ...regrasArq.map((f) => `${f}:${statSync(f).mtimeMs}`)].join('|')
    if (this.cache?.chave === chave) return this.cache
    const regras = regrasDoUsuario(regrasArq.map((f) => readFileSync(f, 'utf8')))
    const fichas = skills.map((s) => ({
      nome: s.name,
      descricao: s.description,
      quando: frasesQuando(s.description),
      regras: regras.get(s.name) ?? [],
      arquivo: s.skillFile
    }))
    this.cache = { chave, fichas, sistema: promptSistema(fichas) }
    return this.cache
  }

  /**
   * A decisão desta mensagem e o bloco que vai junto do pedido ('' = nada). `conversa` é o fim da
   * conversa ANTES desta mensagem.
   */
  async decidir(pedido: string, conversa: string, turnoId?: string): Promise<{ bloco: string; decisao: DecisaoSkillado | null }> {
    this.ultimoTurnoId = turnoId
    const agora = this.deps.agora ?? Date.now
    const t0 = agora()
    const passos: PassoSkillado[] = []
    const passo = (p: Omit<PassoSkillado, 'ms'>): void => {
      passos.push({ ...p, ms: agora() - t0 })
    }
    const base = { convId: this.deps.convId, indicar: [] as string[], carregar: null, carregou: false, motivo: '' }
    const evento = (e: Partial<EventoSkillado> & Pick<EventoSkillado, 'estado'>): void =>
      this.publicar({ ...base, fixadas: [...this.fixadas], naConversa: [...this.carregadas], ...e, ms: agora() - t0, passos: [...passos] })
    this.ultimoPedido = pedido
    try {
      const { fichas, sistema } = this.catalogo()
      if (!fichas.length || !pedido.trim()) return { bloco: '', decisao: null }
      evento({ estado: 'pensando' })

      // 1. histórico: o que pedidos parecidos do usuário usaram (dica ao modelo) e o quanto o pedido parece
      //    com algum que usou skill (`topo`)
      const consulta = (await this.deps.historico?.consultar(pedido).catch(() => null)) ?? { vizinhas: [], topo: null }
      const historico = consulta.vizinhas
      const noCatalogo = new Set(fichas.map((f) => f.nome))
      const dicas = historico.filter((h) => noCatalogo.has(h.skill)).slice(0, 5)
      passo({ etapa: 'historico', texto: dicas.length ? 'pedidos parecidos seus usaram' : 'nenhum pedido parecido com skill', skills: dicas.map((h) => ({ nome: h.skill, nota: h.vezes })) })
      evento({ estado: 'pensando' })

      // 2. a conta decide os casos claros, como nas memórias (pedido do usuário, 02/12; cascata
      //    "equilibrada" do estudo de 01/12): o pedido cita a skill pelo nome → ela, sem modelo; o pedido
      //    parece MENOS com os que usaram skill do que a mediana dos pedidos recentes → nenhuma, sem modelo.
      //    O meio vai ao modelo (~metade das mensagens).
      const corte = corteCalado()
      const citadaNoPedido = fichas.find((f) => citada(f.nome, pedido))
      const calado = !citadaNoPedido && consulta.topo !== null && corte !== null && consulta.topo < corte
      if (consulta.topo !== null) lembrarTopo(consulta.topo)
      const uso: UsoTokens = {}
      let decisao: DecisaoSkillado | null
      if (citadaNoPedido) {
        decisao = { indicar: [citadaNoPedido.nome], carregar: citadaNoPedido.nome, motivo: 'você citou a skill no pedido' }
        passo({ etapa: 'conta', texto: 'você citou a skill no pedido', skills: [{ nome: citadaNoPedido.nome }] })
      } else if (calado) {
        decisao = { indicar: [], carregar: null, motivo: '' }
        passo({ etapa: 'conta', texto: 'pedido diferente dos que costumam usar skill: nenhuma' })
      } else {
        // 3. o modelo decide o meio (catálogo + regras + conversa + arquivos + dica)
        const entrada: EntradaSkillado = { pedido, conversa, arquivos: this.arquivos }
        const resposta = await this.deps.perguntar(sistema, promptPedido(entrada, dicas), uso)
        decisao = lerDecisao(resposta, noCatalogo)
        if (!decisao) {
          passo({ etapa: 'modelo', texto: 'o modelo não respondeu' })
          this.registrar({ tipo: 'erro', pedido: pedido.slice(0, 200), resposta: resposta === null ? null : resposta.slice(0, 300), ms: agora() - t0 })
          evento({ estado: 'erro', motivo: 'sem resposta do modelo' })
          return { bloco: '', decisao: null }
        }
        passo({ etapa: 'modelo', texto: decisao.indicar.length ? decisao.motivo || 'indicou' : 'nenhuma skill para este pedido', skills: decisao.indicar.map((nome) => ({ nome })) })
      }
      const caminho = citadaNoPedido || calado ? 'conta' : 'modelo'

      // 3. trava do carregar sozinho (medido em 01/12: sem trava, o modelo acertou 15 e errou 53 —
      //    docs/SKILLADO.md): o PEDIDO cita a skill ou bate com uma regra do usuário. Fora disso, fica em
      //    observação: "teria carregado".
      const ficha = decisao.carregar ? fichas.find((f) => f.nome === decisao.carregar) : undefined
      const porCitacao = !!ficha && citada(ficha.nome, pedido)
      const regra = ficha?.regras.find((r) => regraBate(r, pedido))
      const permitido = porCitacao || !!regra
      if (decisao.carregar) {
        passo({
          etapa: 'trava',
          texto: porCitacao ? 'você citou a skill no pedido' : regra ? `regra sua: "${regra}"` : 'sem regra sua nem citação: só indicou',
          skills: [{ nome: decisao.carregar }]
        })
      }
      const bloco = this.bloco(decisao, fichas, permitido)
      const carregou = permitido && bloco.includes(`"${decisao.carregar}" carregada`)
      passo({ etapa: 'resultado', texto: carregou ? 'manual junto do pedido' : decisao.indicar.length ? 'só a indicação' : 'nada vai junto' })
      evento({ estado: 'pronto', ...decisao, carregou })
      registrarDecisao({
        tipo: 'skill.escolha', convId: this.deps.convId, turnoId, modelo: caminho === 'conta' ? 'conta' : SKILLADO_MODELO,
        dados: {
          palavrasPedido: pedido.split(/\s+/).filter(Boolean).length, temConversa: !!conversa.trim(), arquivos: this.arquivos.length,
          historico: dicas.map((h) => ({ skill: h.skill, vezes: h.vezes, votos: Number(h.votos.toFixed(4)) })),
          indicar: decisao.indicar, carregar: decisao.carregar, carregou, trava: porCitacao ? 'citada' : regra ? 'regra' : decisao.carregar ? 'observacao' : null,
          catalogo: fichas.length, caminho, topo: consulta.topo, corte, tokens: uso.tokens ?? null, tokensDetalhe: uso.detalhe ?? null, ms: agora() - t0
        }
      })
      this.registrar({ tipo: 'decidiu', pedido: pedido.slice(0, 300), indicar: decisao.indicar, carregar: decisao.carregar, carregou, historico: dicas.map((d) => d.skill), ms: agora() - t0 })
      return { bloco, decisao }
    } catch (erro) {
      this.registrar({ tipo: 'erro', pedido: pedido.slice(0, 200), excecao: erro instanceof Error ? erro.message.slice(0, 300) : String(erro), ms: agora() - t0 })
      evento({ estado: 'erro', motivo: 'falhou' })
      return { bloco: '', decisao: null }
    }
  }

  /**
   * A decisão chegou depois de a mensagem sair: vai pelo gancho, que corta em 10.000 caracteres — então
   * sem o manual. A que seria carregada vira uma ordem de ler pela ferramenta Skill, deixa de contar como
   * carregada (pode ir inteira numa próxima mensagem) e o painel é corrigido.
   */
  atrasada(d: DecisaoSkillado, bloco: string): string {
    if (!bloco) return ''
    const linhas = bloco.split('\n').filter((l) => l.startsWith('[SKILLADO] ') || l.startsWith('Use a ferramenta Skill'))
    const carregadas = [...bloco.matchAll(/\[SKILLADO: "([^"]+)" carregada/g)].map((m) => m[1])
    for (const nome of carregadas) {
      this.carregadas.delete(nome)
      linhas.push(`Leia AGORA a skill "${nome}" com a ferramenta Skill antes de seguir: é o manual central deste pedido.`)
      this.registrar({ tipo: 'atrasou', carregar: nome })
    }
    if (carregadas.length && this.ultimoEvento) this.publicar({ ...this.ultimoEvento, carregou: false, naConversa: [...this.carregadas] })
    return linhas.join('\n')
  }

  private bloco(d: DecisaoSkillado, fichas: readonly FichaSkill[], permitido: boolean): string {
    const linhas: string[] = []
    if (d.indicar.length) {
      linhas.push(
        `[SKILLADO] Skills para este pedido: ${d.indicar.join(', ')}${d.motivo ? ` — ${d.motivo.replace(/[.!\s]+$/, '')}` : ''}.`,
        'Use a ferramenta Skill para ler as indicadas que ainda não estão abaixo nem no histórico.'
      )
    }
    // A do modelo (com trava) vai inteira, uma vez por conversa. As ligadas pelo usuário saem antes, na hora
    // (consumirFixadas).
    const inteiras = permitido && d.carregar ? [d.carregar] : []
    for (const nome of inteiras) {
      const ficha = fichas.find((f) => f.nome === nome)
      if (!ficha?.arquivo || this.carregadas.has(nome)) continue
      try {
        let corpo = corpoSemCabecalho(readFileSync(ficha.arquivo, 'utf8'))
        if (corpo.length > SKILLADO_MAX_CARREGADA) corpo = `${corpo.slice(0, SKILLADO_MAX_CARREGADA)}\n…(cortado: leia o resto com a ferramenta Skill "${nome}")`
        linhas.push('', `[SKILLADO: "${nome}" carregada — siga este manual]`, corpo, '[/SKILLADO]')
        this.carregadas.add(nome)
      } catch {
        // arquivo sumiu: fica só a indicação
      }
    }
    return linhas.join('\n')
  }
}
