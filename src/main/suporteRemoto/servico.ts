// A sessão de suporte remoto com UMA máquina (várias ao mesmo tempo: sessoes.ts), usada por
// quantas conversas pedirem (a mesma máquina pedida noutra conversa entra sem perguntar ao
// cliente). Pareia no relay, ouve os eventos, entrega a config do servidor MCP `remoto` às
// conversas da sessão e avisa a tela a cada mudança. O token não vai a log, registro,
// configuração, status da tela nem mensagem do chat: fora desta memória, só CIFRADO pelo
// sistema (sessaoGuardada.ts), para a sessão sobreviver a um reinício do app.
import type { McpHttpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import {
  SUPORTE_LIMITES,
  codigoSuporteValido,
  normalizarCodigoSuporte,
  type SuporteAvisoSessao,
  type SuporteCredencial,
  type SuporteEstadoRecurso,
  type SuporteEstadoSessao,
  type SuporteEvento,
  type SuporteInfoExe,
  type SuporteMaquina,
  type SuporteRecurso,
  type SuporteStatus
} from '../../shared/suporteRemoto'
import type { HistoricoDeMaquinas } from './historico'
import { PREFIXO_REMOTO, RegistroDeChamadas, type ChamadaRegistrada } from './registro'
import { baseDoRelay, encerrar, ouvirEventos, parear, presenca, urlMcp, type FalhaParear } from './relay'
import type { GuardaDaSessao } from './sessaoGuardada'

export const SUPORTE_DESLIGADO = 'Suporte remoto desativado. Ative “Suporte Remoto” nas Configurações.'
const CAIU = 'A conexão com o computador do cliente caiu.'
export const RECONECTANDO = 'O computador do cliente ficou sem conexão. A sessão continua e volta sozinha, sem pedir de novo a permissão.'
export const RETOMADA_PERDIDA = 'A sessão com o cliente terminou enquanto o Agent Code estava fechado. Conecte de novo.'
export const SEM_PERGUNTAR_INDISPONIVEL =
  'Conectado, mas o acesso “sem perguntar” não está disponível neste computador: a proteção de senhas do sistema não respondeu. O cliente continua clicando em Permitir.'

export interface SuporteServicoDeps {
  /** Lidos na hora de cada uso: o interruptor e o nome valem ao vivo. */
  ajustes: () => { ativado: boolean; tecnico: string }
  base?: () => string
  fetchImpl?: typeof fetch
  registro?: RegistroDeChamadas
  /** Histórico local das máquinas conectadas (sem ele, nada é lembrado). */
  historico?: HistoricoDeMaquinas
  /** Credencial deste PC; resolve null quando a proteção de segredos do sistema não está disponível. */
  credencial?: () => Promise<SuporteCredencial | null>
  /** Nome deste PC do técnico (`os.hostname()`), mostrado ao cliente. */
  pcTecnico?: () => string
  /** Quanto esperar a resposta do relay antes de mostrar "aguardando o cliente". */
  aguardandoAposMs?: number
  mortoMs?: number
  /** Conversas abertas, divididas entre as sessões (sessoes.ts); sem ele, só desta. */
  conversas?: Map<string, () => Promise<void>>
  /** Onde a sessão aberta fica guardada para voltar depois de reiniciar (sem ela, só memória). */
  sessaoGuardada?: GuardaDaSessao
}

interface SessaoViva {
  id: string
  token: string
  codigo: string
  confiavel: boolean
  info: SuporteInfoExe
  recursos: Partial<Record<SuporteRecurso, SuporteEstadoRecurso>>
  /** O exe caiu e o relay espera a volta dele. */
  semCliente?: boolean
  parar: () => void
}

/** O nome do PC vai à janela do cliente: uma linha de texto visível. */
const limparPc = (pc: string): string => pc.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64)

/** `avisado`: a falha já virou aviso do estado (o cliente recusou). */
export type ResultadoConectar = { ok: true; info: SuporteInfoExe } | { ok: false; mensagem: string; avisado?: true }

function mensagemDaFalha(erro: FalhaParear, esperaSeg?: number): string {
  switch (erro) {
    case 'codigo':
      return 'Nenhum cliente com esse código. Confira os 9 dígitos com o cliente: o código muda cada vez que ele abre o programa.'
    case 'recusado':
      return 'O cliente não permitiu o acesso (ou não respondeu em 1 minuto).'
    case 'ocupado':
      return 'Já existe um técnico conectado ou um pedido em aberto nesse código. Se a sessão era sua e se perdeu, peça ao cliente para fechar e abrir o Agent Code Suporte.'
    case 'bloqueado':
      return `Muitas tentativas erradas. Tente de novo em ${Math.max(1, Math.ceil((esperaSeg ?? 600) / 60))} min.`
    case 'desligado':
      return 'O suporte remoto está desligado no servidor.'
    case 'invalido':
      return 'O código ou o seu nome não foram aceitos. Confira os dois.'
    case 'rede':
      return 'Não foi possível falar com o servidor do suporte. Confira a internet e tente de novo.'
    default:
      return 'O servidor do suporte respondeu algo inesperado. Tente de novo.'
  }
}

export class SuporteRemotoServico {
  private estado: SuporteEstadoSessao = 'desligado'
  /** A conversa mais recente da sessão (a faixa e a retomada partem dela). */
  private convId: string | null = null
  /** Todas as conversas que usam a sessão, a de `convId` incluída. */
  private readonly convs = new Set<string>()
  /** Máquina da sessão ou da tentativa em curso. */
  private codigo: string | null = null
  private viva: SessaoViva | null = null
  private aviso: SuporteAvisoSessao | undefined
  private avisos = 0
  private tentativa: AbortController | null = null
  private readonly ouvintes = new Set<(status: SuporteStatus) => void>()
  /** Conversa → como a sessão dela religa ou tira os servidores MCP (sessaoMcp.ts). */
  private readonly conversas: Map<string, () => Promise<void>>
  /** As conversas da sessão que acabou por último (o aviso dela ainda é delas). */
  private anteriores: ReadonlySet<string> = new Set()
  /** Id da última sessão de pé, para achar as chamadas dela no registro. */
  ultimaSessao: string | null = null
  readonly registro: RegistroDeChamadas

  constructor(private readonly deps: SuporteServicoDeps) {
    this.conversas = deps.conversas ?? new Map()
    this.registro = deps.registro ?? new RegistroDeChamadas(() => null)
  }

  private base(): string {
    return (this.deps.base ?? baseDoRelay)()
  }

  status(): SuporteStatus {
    const viva = this.viva
    return {
      estado: this.estado,
      convId: this.convId,
      ...(this.convs.size ? { convIds: [...this.convs] } : {}),
      ...(this.codigo && this.estado !== 'desligado' ? { codigo: this.codigo } : {}),
      ...(viva
        ? { pc: viva.info.pc, sistema: `${viva.info.sistema} ${viva.info.versaoSistema}`.trim(), admin: viva.info.admin, confiavel: viva.confiavel, recursos: { ...viva.recursos } }
        : {}),
      ...(this.aviso ? { aviso: this.aviso } : {})
    }
  }

  onChange(ouvinte: (status: SuporteStatus) => void): () => void {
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

  private mudar(estado: SuporteEstadoSessao, convId: string | null, aviso?: Omit<SuporteAvisoSessao, 'n'>): void {
    this.estado = estado
    this.convId = convId
    if (convId) this.convs.add(convId)
    else {
      if (this.convs.size) this.anteriores = new Set(this.convs)
      this.convs.clear()
    }
    if (estado === 'desligado') this.codigo = null
    if (aviso) this.aviso = { n: ++this.avisos, ...aviso }
    else if (estado !== 'desligado' && estado !== 'caiu') this.aviso = undefined
    this.avisar()
  }

  /** A sessão do agente daquela conversa se apresenta; devolve como sair. */
  registrarConversa(convId: string, aplicar: () => Promise<void>): () => void {
    this.conversas.set(convId, aplicar)
    return () => {
      if (this.conversas.get(convId) === aplicar) this.conversas.delete(convId)
    }
  }

  private async aplicarNa(convId: string | null): Promise<void> {
    if (!convId) return
    try {
      await this.conversas.get(convId)?.()
    } catch {
      /* a sessão do agente pode ter morrido no meio: ela reaplica ao subir */
    }
  }

  /** O interruptor de Configurações mudou: toda conversa aberta ganha ou perde o servidor `suporte`. */
  async ajustesMudaram(): Promise<void> {
    if (!this.deps.ajustes().ativado && this.estado !== 'desligado') await this.desconectar()
    await Promise.all([...this.conversas.values()].map((aplicar) => aplicar().catch(() => undefined)))
  }

  /** A conversa usa a sessão (conectou ou entrou na mesma máquina). */
  naSessao(convId: string): boolean {
    return this.estado !== 'desligado' && this.convs.has(convId)
  }

  /** A conversa usava a sessão que acabou aqui. */
  foiDa(convId: string): boolean {
    return this.anteriores.has(convId)
  }

  /** Config do servidor MCP `remoto`: só para as conversas da sessão e só com ela de pé. */
  mcpDaConversa(convId: string): McpHttpServerConfig | null {
    const viva = this.viva
    if (!viva || this.estado !== 'conectado' || !this.convs.has(convId)) return null
    return {
      type: 'http',
      url: urlMcp(this.base(), viva.id),
      headers: { Authorization: `Bearer ${viva.token}` },
      timeout: SUPORTE_LIMITES.comandoMaximoMs
    }
  }

  /** Id da sessão de pé naquela conversa (para o registro), ou null. */
  sessaoDaConversa(convId: string): string | null {
    return this.viva && this.estado === 'conectado' && this.convs.has(convId) ? this.viva.id : null
  }

  async conectar(convId: string, codigoBruto: string): Promise<ResultadoConectar> {
    const ajustes = this.deps.ajustes()
    if (!ajustes.ativado) return { ok: false, mensagem: SUPORTE_DESLIGADO }
    const tecnico = ajustes.tecnico.trim()
    if (!tecnico) return { ok: false, mensagem: 'Falta o seu nome em Configurações > Suporte Remoto.' }
    const codigo = normalizarCodigoSuporte(String(codigoBruto ?? ''))
    // A mesma máquina já conectada: esta conversa passa a usá-la também, sem perguntar de novo ao cliente.
    if (this.estado === 'conectado' && this.viva?.codigo === codigo) return this.juntar(convId, this.viva)
    if (this.estado === 'conectando' || this.estado === 'aguardando' || this.estado === 'conectado') {
      return {
        ok: false,
        mensagem:
          this.estado === 'conectado'
            ? 'Já existe uma sessão aberta com outro computador. Encerre aquela antes de conectar neste.'
            : 'Já existe uma conexão em andamento. Espere terminar e tente de novo.'
      }
    }
    if (!codigoSuporteValido(codigo)) {
      return { ok: false, mensagem: `O código tem ${SUPORTE_LIMITES.codigoDigitos} dígitos. Peça ao cliente para ler de novo.` }
    }

    const tentativa = new AbortController()
    this.tentativa = tentativa
    this.codigo = codigo
    this.convs.clear() // sobra de uma sessão que caiu
    this.mudar('conectando', convId)
    // Erro de código volta na hora; se demorou, é a janela do cliente perguntando.
    const aguardando = setTimeout(() => {
      if (this.tentativa === tentativa && this.estado === 'conectando') this.mudar('aguardando', convId)
    }, this.deps.aguardandoAposMs ?? 1500)
    // Sem credencial (proteção do sistema fora) o cliente só é perguntado, como no exe v1.
    const credencial = this.deps.credencial ? await this.deps.credencial().catch(() => null) : undefined
    const pcTecnico = limparPc(this.deps.pcTecnico?.() ?? '')
    const resultado = await parear(
      this.base(),
      { codigo, tecnico, ...(pcTecnico ? { pcTecnico } : {}), ...(credencial ? { credencial } : {}) },
      { fetchImpl: this.deps.fetchImpl, signal: tentativa.signal }
    )
    clearTimeout(aguardando)
    if (this.tentativa !== tentativa) {
      // O técnico desistiu no meio (desconectar): se o relay chegou a parear, fecha lá.
      if (resultado.ok) void encerrar(this.base(), resultado.sessao.sessao, resultado.sessao.token, { fetchImpl: this.deps.fetchImpl })
      return { ok: false, mensagem: 'A conexão foi cancelada.' }
    }
    this.tentativa = null
    if (!resultado.ok) {
      const mensagem = mensagemDaFalha(resultado.erro, resultado.esperaSeg)
      const recusado = resultado.erro === 'recusado'
      this.mudar('desligado', null, { tipo: recusado ? 'recusado' : 'erro', texto: mensagem })
      return { ok: false, mensagem, ...(recusado ? { avisado: true } : {}) }
    }

    const { sessao, token, info } = resultado.sessao
    const recursos: SessaoViva['recursos'] = {}
    const viva: SessaoViva = { id: sessao, token, codigo, confiavel: false, info: { ...info }, recursos, parar: () => undefined }
    this.viva = viva
    this.ultimaSessao = viva.id
    viva.parar = this.ouvir(viva)
    this.mudar('conectado', convId, credencial === null ? { tipo: 'aviso', texto: SEM_PERGUNTAR_INDISPONIVEL } : undefined)
    this.guardar(viva, convId)
    // O histórico não segura a sessão: se gravar falhar, a conexão segue igual.
    const maquina = await this.deps.historico
      ?.registrarConexao({ codigo, pc: info.pc, sistema: `${info.sistema} ${info.versaoSistema}`.trim() })
      .catch(() => null)
    if (maquina?.confiavel && this.viva === viva) {
      viva.confiavel = true
      this.avisar()
    }
    await this.aplicarNa(convId)
    return { ok: true, info }
  }

  /** Mais uma conversa usa a sessão de pé; as outras seguem com ela. */
  private async juntar(convId: string, viva: SessaoViva): Promise<ResultadoConectar> {
    this.mudar('conectado', convId)
    this.guardar(viva, convId)
    await this.aplicarNa(convId)
    return { ok: true, info: viva.info }
  }

  /** A conversa larga a sessão; se era a última, a sessão encerra. Devolve se ela estava na sessão. */
  async sair(convId: string): Promise<boolean> {
    if (!this.naSessao(convId)) return false
    if (this.convs.size <= 1) return this.desconectar()
    this.convs.delete(convId)
    if (this.convId === convId) this.convId = [...this.convs].at(-1) ?? null
    if (this.viva) this.guardar(this.viva, this.convId)
    this.avisar()
    await this.aplicarNa(convId)
    return true
  }

  /** Ouve os eventos da sessão; só o fim dela no relay (404/401) derruba. */
  private ouvir(viva: SessaoViva): () => void {
    return ouvirEventos(
      this.base(),
      viva.id,
      viva.token,
      (evento) => this.aoEvento(viva, evento),
      () => void this.acabar(viva, 'caiu', { tipo: 'caiu', texto: this.retomando(viva) ? RETOMADA_PERDIDA : CAIU }),
      { fetchImpl: this.deps.fetchImpl, mortoMs: this.deps.mortoMs }
    )
  }

  /** A sessão guardada voltando: já tem token, mas o relay ainda não confirmou que segue viva. */
  private retomando(viva: SessaoViva): boolean {
    return this.viva === viva && this.estado === 'conectando' && !this.tentativa
  }

  /** Grava (ou apaga, com null) a sessão aberta para ela sobreviver a um reinício do app. */
  private guardar(viva: SessaoViva | null, convId?: string | null): void {
    const guarda = this.deps.sessaoGuardada
    if (!guarda) return
    void guarda.guardar(
      viva && convId
        ? { base: this.base(), sessao: viva.id, token: viva.token, codigo: viva.codigo, convId, outras: [...this.convs].filter((c) => c !== convId), info: { ...viva.info } }
        : null
    )
  }

  /**
   * Ao abrir o app: a sessão que estava aberta antes do reinício (atualização, travada,
   * fechar e abrir) volta para a mesma conversa, sem perguntar de novo ao cliente. Fica
   * "conectando" até o relay confirmar; se a sessão acabou lá enquanto o app estava fechado,
   * vira "caiu" e o técnico conecta de novo. Devolve se havia sessão para retomar.
   */
  async retomar(): Promise<boolean> {
    const guarda = this.deps.sessaoGuardada
    if (!guarda || this.ocupado()) return false
    const salva = await guarda.ler()
    if (!salva || this.ocupado()) return false
    if (!this.deps.ajustes().ativado || salva.base !== this.base()) {
      // Desligado enquanto o app estava fechado (ou outro relay): libera o cliente.
      void guarda.guardar(null)
      if (salva.base === this.base()) void encerrar(salva.base, salva.sessao, salva.token, { fetchImpl: this.deps.fetchImpl })
      return false
    }
    const viva: SessaoViva = { id: salva.sessao, token: salva.token, codigo: salva.codigo, confiavel: false, info: { ...salva.info }, recursos: {}, parar: () => undefined }
    this.viva = viva
    this.ultimaSessao = viva.id
    this.codigo = salva.codigo
    this.convs.clear()
    for (const c of salva.outras ?? []) this.convs.add(c)
    this.mudar('conectando', salva.convId)
    viva.parar = this.ouvir(viva)
    const maquina = (await this.maquinas()).find((m) => m.codigo === salva.codigo)
    if (maquina?.confiavel && this.viva === viva) {
      viva.confiavel = true
      this.avisar()
    }
    return true
  }

  /** Já há sessão ou tentativa em curso (a retomada não passa por cima). */
  private ocupado(): boolean {
    return this.viva !== null || this.tentativa !== null || (this.estado !== 'desligado' && this.estado !== 'caiu')
  }

  /** As máquinas do histórico, mais recente primeiro (vazio sem histórico). */
  async maquinas(): Promise<SuporteMaquina[]> {
    return (await this.deps.historico?.listar().catch(() => [])) ?? []
  }

  /** Códigos das máquinas confiáveis que estão online agora. Sem credencial ou relay antigo: nenhuma. */
  async presenca(): Promise<string[]> {
    if (!this.deps.ajustes().ativado || !this.deps.credencial) return []
    const codigos = (await this.maquinas()).filter((m) => m.confiavel).map((m) => m.codigo)
    if (!codigos.length) return []
    const credencial = await this.deps.credencial().catch(() => null)
    if (!credencial) return []
    return presenca(this.base(), { ...credencial, codigos }, { fetchImpl: this.deps.fetchImpl })
  }

  private aoEvento(viva: SessaoViva, evento: SuporteEvento): void {
    if (this.viva !== viva) return
    if (evento.evento === 'conectado') {
      if (evento.admin) viva.info.admin = true
      if (this.retomando(viva)) {
        // O relay confirmou a sessão guardada: as conversas dela ganham o `remoto` de volta.
        this.mudar('conectado', this.convId)
        for (const c of this.convs) void this.aplicarNa(c)
        return
      }
      if (viva.semCliente) {
        viva.semCliente = false
        this.aviso = undefined
      }
    } else if (evento.evento === 'reconectando') {
      viva.semCliente = true
      this.aviso = { n: ++this.avisos, tipo: 'aviso', texto: RECONECTANDO }
    } else if (evento.evento === 'admin') {
      viva.info.admin = true
    } else if (evento.evento === 'recurso' && evento.recurso && evento.estado) {
      viva.recursos[evento.recurso] = evento.estado
    } else if (evento.evento === 'confianca' && evento.confianca) {
      viva.confiavel = evento.confianca.estado === 'ligada'
      void this.deps.historico?.atualizarConfianca(viva.codigo, viva.confiavel, evento.confianca.recursos).catch(() => undefined)
    } else if (evento.evento === 'encerrado') {
      const peloCliente = evento.motivo !== 'tecnico'
      void this.acabar(viva, 'desligado', peloCliente ? { tipo: 'encerrado', texto: 'O cliente encerrou a sessão de suporte.' } : undefined)
      return
    } else if (evento.evento === 'caiu') {
      void this.acabar(viva, 'caiu', { tipo: 'caiu', texto: CAIU })
      return
    }
    this.avisar()
  }

  /** Fim da sessão: o token some da memória e a conversa dona perde o servidor `remoto`. */
  private async acabar(viva: SessaoViva, estado: 'desligado' | 'caiu', aviso?: Omit<SuporteAvisoSessao, 'n'>): Promise<void> {
    if (this.viva !== viva) return
    viva.parar()
    this.viva = null
    this.guardar(null)
    const conversa = this.convId
    const todas = [...this.convs]
    // Quando cai, a faixa continua nas conversas da sessão para o técnico ver e reconectar.
    this.mudar(estado, estado === 'caiu' ? conversa : null, aviso)
    await Promise.all(todas.map((c) => this.aplicarNa(c)))
  }

  /** O técnico encerra (ou desiste do pedido em aberto). Devolve se havia o que encerrar. */
  async desconectar(): Promise<boolean> {
    if (this.tentativa) {
      this.tentativa.abort()
      this.tentativa = null
      this.mudar('desligado', null)
      return true
    }
    const viva = this.viva
    if (!viva) {
      if (this.estado === 'desligado') return false
      this.aviso = undefined
      this.mudar('desligado', null)
      return true
    }
    const { id, token } = viva
    await this.acabar(viva, 'desligado')
    await encerrar(this.base(), id, token, { fetchImpl: this.deps.fetchImpl })
    return true
  }

  // ---- registro local das chamadas (agentSession chama nos dois pontos) -------------

  /** A chamada ao `remoto` vai rodar (abre no PreToolUse) ou foi negada (gate ou técnico). */
  registrarDecisao(convId: string, ferramenta: string, input: Record<string, unknown>, toolUseId: string | undefined, liberada: boolean): void {
    if (!ferramenta.startsWith(PREFIXO_REMOTO)) return
    const sessao = this.sessaoDaConversa(convId) ?? ''
    if (!liberada) this.registro.negar(sessao, ferramenta, input, toolUseId)
    else if (toolUseId) this.registro.abrir(toolUseId, sessao, ferramenta, input)
  }

  /** O resultado de uma ferramenta chegou; só fecha o que foi aberto acima. */
  registrarResultado(toolUseId: string, erro: boolean): void {
    if (toolUseId) this.registro.fechar(toolUseId, erro)
  }

  chamadasRecentes(quantas = 10): ChamadaRegistrada[] {
    return this.registro.recentes(quantas)
  }
}
