// As sessões de suporte abertas ao mesmo tempo: uma SuporteRemotoServico por máquina. Cada
// conversa usa UMA máquina por vez (o servidor MCP `remoto` dela aponta para um cliente só,
// para um comando nunca cair no computador errado); conversas diferentes atendem máquinas
// diferentes, ou dividem a mesma.
import type { McpHttpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { normalizarCodigoSuporte, type SuporteMaquina, type SuporteSessaoNaTela, type SuporteStatus } from '../../shared/suporteRemoto'
import { RegistroDeChamadas, type ChamadaRegistrada } from './registro'
import { SuporteRemotoServico, type ResultadoConectar, type SuporteServicoDeps } from './servico'
import type { GuardaDasSessoes, SessaoGuardada } from './sessaoGuardada'

export const CONVERSA_OCUPADA =
  'Esta conversa já está ligada a outro computador. Encerre a sessão dela antes, ou conecte por outra conversa: dá para atender vários computadores ao mesmo tempo, um em cada conversa.'

export type SuporteSessoesDeps = Omit<SuporteServicoDeps, 'sessaoGuardada' | 'conversas'> & {
  /** Onde as sessões abertas ficam guardadas para voltar depois de reiniciar. */
  sessoesGuardadas?: GuardaDasSessoes
}

export class SuporteSessoes {
  private readonly deps: SuporteServicoDeps
  private readonly guarda: GuardaDasSessoes | undefined
  /** Nunca conecta: atende o que não é de uma sessão (histórico, presença, conversas, registro). */
  private readonly comum: SuporteRemotoServico
  /** Em ordem de criação. As encerradas ficam até a próxima conexão, para a tela ver o aviso delas. */
  private readonly sessoes = new Map<string, SuporteRemotoServico>()
  private readonly guardadas = new Map<string, SessaoGuardada>()
  private readonly ouvintes = new Set<(sessoes: SuporteSessaoNaTela[]) => void>()
  private seq = 0

  constructor({ sessoesGuardadas, ...deps }: SuporteSessoesDeps) {
    this.guarda = sessoesGuardadas
    this.deps = { ...deps, registro: deps.registro ?? new RegistroDeChamadas(() => null), conversas: new Map() }
    this.comum = new SuporteRemotoServico(this.deps)
  }

  private criar(salva?: SessaoGuardada): SuporteRemotoServico {
    const id = String(++this.seq)
    if (salva) this.guardadas.set(id, salva)
    const sessao = new SuporteRemotoServico({
      ...this.deps,
      sessaoGuardada: this.guarda && {
        ler: async () => salva ?? null,
        guardar: async (dados) => {
          if (dados) this.guardadas.set(id, dados)
          else this.guardadas.delete(id)
          await this.guarda?.guardar([...this.guardadas.values()])
        }
      }
    })
    sessao.onChange(() => this.avisar())
    this.sessoes.set(id, sessao)
    return sessao
  }

  /** O que a tela vê: as sessões e tentativas em curso, e o aviso das que acabaram. */
  status(): SuporteSessaoNaTela[] {
    return [...this.sessoes].map(([id, s]) => ({ ...s.status(), id })).filter((s) => s.estado !== 'desligado' || s.aviso)
  }

  onChange(ouvinte: (sessoes: SuporteSessaoNaTela[]) => void): () => void {
    this.ouvintes.add(ouvinte)
    return () => this.ouvintes.delete(ouvinte)
  }

  private avisar(): void {
    const status = this.status()
    for (const ouvinte of this.ouvintes) {
      try {
        ouvinte(status)
      } catch {
        /* tela fechada */
      }
    }
  }

  /** A sessão (ou tentativa, ou a que caiu) que a conversa usa agora. */
  private da(convId: string): SuporteRemotoServico | undefined {
    return [...this.sessoes.values()].find((s) => s.naSessao(convId))
  }

  /** A sessão da conversa ou, sem nenhuma, a última que ela usou. */
  private daOuUltima(convId: string): SuporteRemotoServico | undefined {
    return this.da(convId) ?? [...this.sessoes.values()].reverse().find((s) => s.foiDa(convId))
  }

  statusDa(convId: string): SuporteStatus | null {
    return this.daOuUltima(convId)?.status() ?? null
  }

  /** As últimas chamadas ao computador desta conversa; as de outros clientes não entram. */
  chamadasDa(convId: string, quantas = 10): ChamadaRegistrada[] {
    const sessao = this.daOuUltima(convId)?.ultimaSessao?.slice(0, 8)
    return sessao ? this.comum.chamadasRecentes(50).filter((c) => c.sessao === sessao).slice(-quantas) : []
  }

  naSessao(convId: string): boolean {
    return this.da(convId) !== undefined
  }

  mcpDaConversa(convId: string): McpHttpServerConfig | null {
    return this.da(convId)?.mcpDaConversa(convId) ?? null
  }

  sessaoDaConversa(convId: string): string | null {
    return this.da(convId)?.sessaoDaConversa(convId) ?? null
  }

  async conectar(convId: string, codigoBruto: string): Promise<ResultadoConectar> {
    const codigo = normalizarCodigoSuporte(String(codigoBruto ?? ''))
    const atual = this.da(convId)
    const status = atual?.status()
    if (status && status.codigo !== codigo && status.estado !== 'caiu') return { ok: false, mensagem: CONVERSA_OCUPADA }
    for (const [id, s] of this.sessoes) if (s.status().estado === 'desligado') this.sessoes.delete(id)
    // A máquina já conectada noutra conversa é dividida; a nova ganha sessão própria.
    const sessao = [...this.sessoes.values()].find((s) => s.status().codigo === codigo) ?? this.criar()
    if (atual && atual !== sessao) void atual.sair(convId) // a que caiu nesta conversa
    return sessao.conectar(convId, codigoBruto)
  }

  /** A conversa larga a sessão dela; se era a última, a sessão encerra. */
  async sair(convId: string): Promise<boolean> {
    return (await this.da(convId)?.sair(convId)) ?? false
  }

  /** Encerra uma sessão (id da tela) ou, sem id, todas. Devolve se havia o que encerrar. */
  async desconectar(id?: string): Promise<boolean> {
    const alvos = id === undefined ? [...this.sessoes.values()] : [this.sessoes.get(id)]
    return (await Promise.all(alvos.map((s) => s?.desconectar() ?? false))).some(Boolean)
  }

  /** Ao abrir o app: cada sessão aberta antes do reinício volta para as suas conversas. */
  async retomar(): Promise<boolean> {
    const abertas = new Set(this.status().map((s) => s.codigo))
    if (!this.guarda) return false
    const salvas = (await this.guarda.ler()).filter((s) => !abertas.has(s.codigo))
    // Todas entram antes da primeira voltar: a que terminar não apaga as outras do disco.
    const voltando = salvas.map((salva) => this.criar(salva))
    return (await Promise.all(voltando.map((s) => s.retomar()))).some(Boolean)
  }

  registrarConversa(convId: string, aplicar: () => Promise<void>): () => void {
    return this.comum.registrarConversa(convId, aplicar)
  }

  /** O interruptor de Configurações mudou: desligado, todas as sessões acabam. */
  async ajustesMudaram(): Promise<void> {
    if (!this.deps.ajustes().ativado) await this.desconectar()
    await this.comum.ajustesMudaram()
  }

  maquinas(): Promise<SuporteMaquina[]> {
    return this.comum.maquinas()
  }

  presenca(): Promise<string[]> {
    return this.comum.presenca()
  }

  registrarDecisao(convId: string, ...chamada: [ferramenta: string, input: Record<string, unknown>, toolUseId: string | undefined, liberada: boolean]): void {
    ;(this.da(convId) ?? this.comum).registrarDecisao(convId, ...chamada)
  }

  registrarResultado(toolUseId: string, erro: boolean): void {
    this.comum.registrarResultado(toolUseId, erro)
  }
}
