/**
 * Skillado da conversa: a cada mensagem, decide (roteador.ts) quais skills indicar ao agente e, com
 * certeza, carrega o SKILL.md da central junto do pedido. Uma instância por sessão de agente.
 *
 * - Fichas: as skills achadas nas pastas (SessionSkillCatalog) + as regras do usuário ("assunto →
 *   `skill`") do CLAUDE.md/AGENTS.md global e do projeto.
 * - Arquivos: os caminhos que o agente mexeu nesta conversa (Read/Edit/Write) — um .tsx diz "React".
 * - Skill já carregada nesta conversa não vai de novo: o texto dela já está no histórico.
 * Nunca lança: sem decisão, a mensagem segue sem o bloco do Skillado.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { DiscoveredSkill } from '../skillDiscovery'
import { frasesQuando, regraBate, regrasDoUsuario, type EntradaSkillado, type FichaSkill } from './indice'
import { lerDecisao, promptPedido, promptSistema, type DecisaoSkillado } from './roteador'

/** Teto do SKILL.md carregado no pedido (o resto o agente lê pela ferramenta Skill). */
export const SKILLADO_MAX_CARREGADA = 16_000
const MAX_ARQUIVOS = 12

/** Mesmo formato do evento da tela (shared/skillado.ts). */
export interface EventoSkillado {
  convId: string
  estado: 'pensando' | 'pronto' | 'erro'
  indicar: string[]
  carregar: string | null
  /** O SKILL.md foi mesmo junto (a trava deixou); false = só "teria carregado" (observação). */
  carregou: boolean
  motivo: string
  ms: number
}

export interface SkilladoDeps {
  convId: string
  cwd: string
  skills: () => readonly DiscoveredSkill[]
  /** Pergunta ao modelo pequeno: (sistema, pedido) → texto da resposta, ou null. */
  perguntar: (sistema: string, pedido: string) => Promise<string | null>
  aoEvento?: (e: EventoSkillado) => void
  /** Arquivos de regras do usuário (padrão: CLAUDE.md global e do projeto, AGENTS.md). */
  arquivosRegra?: string[]
  /** Uma linha do registro de uso (decisões e skills que o agente usou): o gabarito que se acumula. */
  registrar?: (linha: Record<string, unknown>) => void
  agora?: () => number
}

const arquivosDeRegra = (cwd: string): string[] =>
  [join(homedir(), '.claude', 'CLAUDE.md'), join(cwd, 'CLAUDE.md'), join(cwd, 'AGENTS.md'), join(cwd, '.claude', 'CLAUDE.md')]

/** O pedido cita a skill pelo nome ("usa o frontend-design", "/ux-writing"). */
function citada(nome: string, pedido: string): boolean {
  const alvo = nome.toLowerCase()
  return pedido.toLowerCase().includes(alvo) || pedido.toLowerCase().includes(alvo.replace(/-/g, ' '))
}

function corpoSemCabecalho(md: string): string {
  return md.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
}

export class Skillado {
  private arquivos: string[] = []
  private carregadas = new Set<string>()
  private cache: { chave: string; fichas: FichaSkill[]; sistema: string; arquivosRegra: string[] } | null = null

  constructor(private readonly deps: SkilladoDeps) {}

  /** O agente usou uma ferramenta: guarda o arquivo que ela mexeu (se mexeu). */
  notarFerramenta(nome: string, input: unknown): void {
    const i = (input ?? {}) as Record<string, unknown>
    const caminho = i.file_path ?? i.path ?? i.notebook_path
    if (typeof caminho === 'string' && caminho) {
      this.arquivos = [...this.arquivos.filter((a) => a !== caminho), caminho].slice(-MAX_ARQUIVOS)
    }
    // O agente leu a skill sozinho: não precisa carregar de novo — e entra no gabarito.
    if (nome === 'Skill' && typeof i.skill === 'string') {
      const skill = i.skill.split(':').pop()!
      this.carregadas.add(skill)
      this.registrar({ tipo: 'usou', skill })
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
    const chave = [
      ...skills.map((s) => `${s.name}:${s.modifiedAtMs}`),
      ...regrasArq.map((f) => `${f}:${statSync(f).mtimeMs}`)
    ].join('|')
    if (this.cache?.chave === chave) return this.cache
    const regras = regrasDoUsuario(regrasArq.map((f) => readFileSync(f, 'utf8')))
    const fichas = skills.map((s) => ({
      nome: s.name,
      descricao: s.description,
      quando: frasesQuando(s.description),
      regras: regras.get(s.name) ?? [],
      arquivo: s.skillFile
    }))
    this.cache = { chave, fichas, sistema: promptSistema(fichas), arquivosRegra: regrasArq }
    return this.cache
  }

  /**
   * A decisão desta mensagem e o bloco que vai junto do pedido ('' = nada). `conversa` é o fim da
   * conversa ANTES desta mensagem.
   */
  async decidir(pedido: string, conversa: string): Promise<{ bloco: string; decisao: DecisaoSkillado | null }> {
    const agora = this.deps.agora ?? Date.now
    const t0 = agora()
    const evento = (e: Omit<EventoSkillado, 'convId' | 'ms'>): void => {
      try {
        this.deps.aoEvento?.({ convId: this.deps.convId, ms: agora() - t0, ...e })
      } catch {
        // quem acompanha nunca derruba o envio
      }
    }
    try {
      const { fichas, sistema } = this.catalogo()
      if (!fichas.length || !pedido.trim()) return { bloco: '', decisao: null }
      evento({ estado: 'pensando', indicar: [], carregar: null, carregou: false, motivo: '' })
      const entrada: EntradaSkillado = { pedido, conversa, arquivos: this.arquivos }
      const resposta = await this.deps.perguntar(sistema, promptPedido(entrada))
      const decisao = lerDecisao(resposta, new Set(fichas.map((f) => f.nome)))
      if (!decisao) {
        this.registrar({ tipo: 'erro', pedido: pedido.slice(0, 200), resposta: resposta === null ? null : resposta.slice(0, 300), ms: agora() - t0 })
        evento({ estado: 'erro', indicar: [], carregar: null, carregou: false, motivo: 'sem resposta do modelo' })
        return { bloco: '', decisao: null }
      }
      // Carregar sozinho só com trava (medido em 01/12: sem trava, o modelo acertou 15 e errou 53 —
      // docs/SKILLADO.md): o PEDIDO cita a skill ou bate com uma regra do usuário (a regra é instrução
      // dele; olhar a conversa disparava à toa). Fora disso, fica em observação: "teria carregado".
      const ficha = decisao.carregar ? fichas.find((f) => f.nome === decisao.carregar) : undefined
      const permitido = !!ficha && (citada(ficha.nome, pedido) || ficha.regras.some((r) => regraBate(r, pedido)))
      const bloco = this.bloco(decisao, fichas, permitido)
      const carregou = permitido && bloco.includes('carregada — siga este manual')
      evento({ estado: 'pronto', ...decisao, carregou })
      this.registrar({ tipo: 'decidiu', pedido: pedido.slice(0, 300), indicar: decisao.indicar, carregar: decisao.carregar, carregou, ms: agora() - t0, comRegra: fichas.filter((f) => f.regras.length).length, arquivosRegra: this.cache?.arquivosRegra })
      return { bloco, decisao }
    } catch (erro) {
      this.registrar({ tipo: 'erro', pedido: pedido.slice(0, 200), excecao: erro instanceof Error ? erro.message.slice(0, 300) : String(erro), ms: agora() - t0 })
      evento({ estado: 'erro', indicar: [], carregar: null, carregou: false, motivo: 'falhou' })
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
    const linhas = bloco.split('\n').slice(0, 2)
    if (d.carregar && bloco.includes('carregada — siga este manual')) {
      this.carregadas.delete(d.carregar)
      linhas.push(`Leia AGORA a skill "${d.carregar}" com a ferramenta Skill antes de seguir: é o manual central deste pedido.`)
      try {
        this.deps.aoEvento?.({ convId: this.deps.convId, estado: 'pronto', indicar: d.indicar, carregar: d.carregar, carregou: false, motivo: d.motivo, ms: 0 })
      } catch {
        // painel é só informativo
      }
      this.registrar({ tipo: 'atrasou', carregar: d.carregar })
    }
    return linhas.join('\n')
  }

  private bloco(d: DecisaoSkillado, fichas: readonly FichaSkill[], permitido: boolean): string {
    if (!d.indicar.length) return ''
    const linhas = [
      `[SKILLADO] Skills para este pedido: ${d.indicar.join(', ')}${d.motivo ? ` — ${d.motivo.replace(/[.!\s]+$/, '')}` : ''}.`,
      'Use a ferramenta Skill para ler as indicadas que ainda não estão abaixo nem no histórico.'
    ]
    const nome = d.carregar
    const ficha = nome ? fichas.find((f) => f.nome === nome) : undefined
    if (permitido && nome && ficha?.arquivo && !this.carregadas.has(nome)) {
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
