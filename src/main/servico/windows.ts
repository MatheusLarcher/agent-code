/**
 * Modo serviço no Windows (card `dec-sessao-sempre-aberta`): um serviço de verdade
 * (AgentCode.Vigia, LocalSystem, src/main/servico/native/) que abre o app na
 * sessão do usuário com o token DELE, relança se cair, aplica a prioridade e não
 * deixa o PC suspender; login automático com a senha guardada como segredo LSA.
 *
 * Fluxo de ligar: a senha é conferida pelo próprio vigia rodando como o usuário
 * (`validar-senha`, pela entrada padrão), o serviço é instalado com UMA confirmação
 * do UAC e a senha segue pelo canal protegido do vigia (pipe só da conta, do
 * SYSTEM e dos administradores). Nunca em arquivo, linha de comando ou log.
 * Desligar: o vigia se desfaz sozinho (dá para pedir do celular, sem UAC); se ele
 * não responder, o plano B é o script de remoção como administrador.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { runAsAdmin, type AdminRunReply } from '../adminRun/adminRun'
import type { AlvoApp, PlataformaServico, ResultadoPlataforma, SituacaoVigia } from './contrato'
import { scriptInstalar, scriptRemover, VIGIA_EXE, VIGIA_INSTALADO_OK, VIGIA_REMOVIDO_OK, VIGIA_SERVICO, type ContaWindows } from './windowsScripts'

export const VIGIA_PIPE = '\\\\.\\pipe\\AgentCodeVigia'

/** O que o vigia responde (Canal.cs): `ok` e, na falha, um código conhecido. */
export interface RespostaVigia {
  ok: boolean
  codigo?: string
  mensagem?: string
  [campo: string]: unknown
}

export type Validacao = ({ ok: true } & ContaWindows) | { ok: false; codigo: string; mensagem?: string }

/** Os códigos do vigia em português de leigo (um lugar só para as duas pontas). */
export function textoDoCodigo(codigo: string | undefined, detalhe?: string): string {
  switch (codigo) {
    case 'senha-errada':
      return 'Senha incorreta. Digite a senha que você usa para entrar no Windows (não o PIN).'
    case 'sem-senha':
      return 'Sua conta do Windows não tem senha, e sem senha o Windows não entra nela sozinho. Crie uma senha em Configurações do Windows › Contas › Opções de entrada e tente de novo.'
    case 'hello':
      return 'Este Windows só deixa entrar com o Windows Hello (PIN, rosto ou digital), e assim ele não entra sozinho na conta. Em Configurações do Windows › Contas › Opções de entrada, desligue "Permitir somente a entrada do Windows Hello" e tente de novo.'
    case 'outra-conta':
      return 'O modo serviço foi ligado por outra conta deste computador. Desligue por ela antes.'
    default:
      return `O vigia não conseguiu concluir${detalhe ? `: ${detalhe}` : '.'}`
  }
}

export interface WindowsDeps {
  /** O vigia que veio com o app (resources/servico-vigia ou out/servico-vigia). */
  binario: () => string | null
  admin: (script: string, motivo: string) => Promise<AdminRunReply>
  pedir: (pedido: Record<string, unknown>, timeoutMs?: number) => Promise<RespostaVigia | null>
  validar: (binario: string, senha: string) => Promise<Validacao>
  /** O serviço existe no registro do Windows. */
  instalado: () => Promise<boolean>
  esperar: (ms: number) => Promise<void>
}

/** Fala com o vigia pelo pipe: uma linha JSON de ida, uma de volta. null = não respondeu. */
export function pedirAoVigia(pedido: Record<string, unknown>, timeoutMs = 5_000, caminho = VIGIA_PIPE): Promise<RespostaVigia | null> {
  return new Promise((resolve) => {
    let buffer = ''
    let fim = false
    const terminar = (valor: RespostaVigia | null): void => {
      if (fim) return
      fim = true
      clearTimeout(prazo)
      socket.destroy()
      resolve(valor)
    }
    const socket = connect(caminho)
    const prazo = setTimeout(() => terminar(null), timeoutMs)
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(`${JSON.stringify(pedido)}\n`))
    socket.on('data', (parte: string) => {
      buffer += parte
      const quebra = buffer.indexOf('\n')
      if (quebra < 0) return
      try {
        const v = JSON.parse(buffer.slice(0, quebra)) as RespostaVigia
        terminar(v && typeof v.ok === 'boolean' ? v : null)
      } catch {
        terminar(null)
      }
    })
    socket.on('error', () => terminar(null))
    socket.on('close', () => terminar(null))
  })
}

/** `AgentCode.Vigia.exe validar-senha`: roda como o usuário; a senha vai pela entrada padrão. */
export function validarSenhaComVigia(binario: string, senha: string, timeoutMs = 20_000): Promise<Validacao> {
  return new Promise((resolve) => {
    const filho = spawn(binario, ['validar-senha'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    let saida = ''
    const prazo = setTimeout(() => filho.kill(), timeoutMs)
    filho.stdout.setEncoding('utf8')
    filho.stdout.on('data', (parte: string) => (saida = (saida + parte).slice(-4000)))
    filho.on('error', (error) => {
      clearTimeout(prazo)
      resolve({ ok: false, codigo: 'erro', mensagem: error.message })
    })
    filho.on('close', () => {
      clearTimeout(prazo)
      resolve(lerValidacao(saida))
    })
    filho.stdin.on('error', () => undefined)
    filho.stdin.end(`${senha}\n`, 'utf8')
  })
}

/** A última linha JSON da saída do `validar-senha`. */
export function lerValidacao(saida: string): Validacao {
  const linha = saida.trim().split(/\r?\n/).pop() ?? ''
  try {
    const v = JSON.parse(linha) as Record<string, unknown>
    if (v.ok === true && typeof v.usuario === 'string' && typeof v.dominio === 'string' && typeof v.sid === 'string') {
      return { ok: true, usuario: v.usuario, dominio: v.dominio, sid: v.sid }
    }
    return { ok: false, codigo: typeof v.codigo === 'string' ? v.codigo : 'erro', mensagem: typeof v.mensagem === 'string' ? v.mensagem : undefined }
  } catch {
    return { ok: false, codigo: 'erro', mensagem: 'o vigia não respondeu à conferência da senha' }
  }
}

function servicoNoRegistro(): Promise<boolean> {
  return new Promise((resolve) => {
    const filho = spawn('reg.exe', ['query', `HKLM\\SYSTEM\\CurrentControlSet\\Services\\${VIGIA_SERVICO}`], { windowsHide: true, stdio: 'ignore' })
    filho.on('error', () => resolve(false))
    filho.on('close', (code) => resolve(code === 0))
  })
}

function binarioPadrao(): string | null {
  const candidatos = [
    join(process.resourcesPath ?? '', 'servico-vigia', VIGIA_EXE),
    join(import.meta.dirname, '..', 'servico-vigia', VIGIA_EXE)
  ]
  return candidatos.find((c) => existsSync(c)) ?? null
}

const PADRAO: WindowsDeps = {
  binario: binarioPadrao,
  admin: (script, motivo) => runAsAdmin({ script, motivo, timeout_s: 180 }),
  pedir: pedirAoVigia,
  validar: validarSenhaComVigia,
  instalado: servicoNoRegistro,
  esperar: (ms) => new Promise((r) => setTimeout(r, ms))
}

export class PlataformaWindows implements PlataformaServico {
  readonly sistema = 'windows' as const
  private readonly deps: WindowsDeps

  constructor(deps: Partial<WindowsDeps> = {}) {
    this.deps = { ...PADRAO, ...deps }
  }

  async indisponivel(): Promise<string | null> {
    return this.deps.binario() ? null : 'O vigia do modo serviço não veio nesta instalação. Atualize o Agent Code para usar.'
  }

  async situacao(): Promise<SituacaoVigia> {
    const instalado = await this.deps.instalado()
    if (!instalado) return { instalado: false, rodando: false }
    const r = await this.deps.pedir({ acao: 'estado' }, 2_000)
    return { instalado: true, rodando: r?.ok === true }
  }

  async ligar(senha: string, alvo: AlvoApp): Promise<ResultadoPlataforma> {
    const binario = this.deps.binario()
    if (!binario) return { ok: false, mensagem: (await this.indisponivel()) ?? 'O vigia não está disponível.' }
    const conta = await this.deps.validar(binario, senha)
    if (!conta.ok) return { ok: false, mensagem: textoDoCodigo(conta.codigo, conta.mensagem) }
    const r = await this.deps.admin(
      scriptInstalar(binario, alvo, conta),
      'Instalar o vigia do modo serviço, que mantém o Agent Code sempre aberto.'
    )
    if (!r.ok) return falhaAdmin(r, 'Não foi possível instalar o vigia')
    if (!r.text.includes(VIGIA_INSTALADO_OK)) return { ok: false, mensagem: `A instalação do vigia não terminou: ${resumo(r.text)}` }
    if (!(await this.esperarVigia())) {
      await this.desligar()
      return { ok: false, mensagem: 'O vigia foi instalado mas não respondeu. Nada ficou ligado; tente de novo.' }
    }
    const resposta = await this.deps.pedir({ acao: 'senha', senha }, 20_000)
    if (resposta?.ok !== true) {
      await this.desligar()
      return { ok: false, mensagem: textoDoCodigo(resposta?.codigo, resposta?.mensagem) }
    }
    return {
      ok: true,
      mensagem: 'Modo serviço ligado. Quando o PC ligar, o Windows entra sozinho na sua conta, bloqueia a tela e abre o Agent Code.'
    }
  }

  async desligar(): Promise<ResultadoPlataforma> {
    const ok = { ok: true, mensagem: 'Modo serviço desligado. O computador volta a pedir a senha ao ligar e a prioridade volta ao normal.' }
    if (await this.deps.instalado()) {
      // O vigia se desfaz sozinho (login automático, segredo, energia, prioridade) e se remove.
      const r = await this.deps.pedir({ acao: 'desligar' }, 15_000)
      if (r?.ok === true) {
        for (let i = 0; i < 30; i++) {
          if (!(await this.deps.instalado())) return ok
          await this.deps.esperar(500)
        }
      }
    }
    const binario = this.deps.binario()
    if (!binario) return { ok: false, mensagem: 'O vigia não respondeu e o app não tem como removê-lo nesta instalação.' }
    // Plano B (ou sobra de um vigia removido por fora): limpeza como administrador.
    const r = await this.deps.admin(scriptRemover(binario), 'Desligar o modo serviço e desfazer o login automático.')
    if (!r.ok) return falhaAdmin(r, 'Não foi possível desligar o modo serviço')
    if (!r.text.includes(VIGIA_REMOVIDO_OK)) return { ok: false, mensagem: `A remoção não terminou: ${resumo(r.text)}` }
    return ok
  }

  private async esperarVigia(): Promise<boolean> {
    for (let i = 0; i < 30; i++) {
      if ((await this.deps.pedir({ acao: 'estado' }, 1_000))?.ok === true) return true
      await this.deps.esperar(500)
    }
    return false
  }
}

const resumo = (texto: string): string => texto.replace(/\s+/g, ' ').trim().slice(-300) || 'sem detalhes'

function falhaAdmin(r: AdminRunReply, prefixo: string): ResultadoPlataforma {
  if (/recusou a confirmação/i.test(r.text)) return { ok: false, cancelado: true, mensagem: 'Confirmação de administrador recusada. Nada mudou.' }
  return { ok: false, mensagem: `${prefixo}: ${resumo(r.text)}` }
}
