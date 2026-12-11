/**
 * O núcleo do modo serviço (contrato em contrato.ts): o estado que o resto do app
 * consulta na hora (`ligado()`, síncrono — o X da janela não pode esperar), o
 * ligar/desligar pela plataforma, a checagem depois de reiniciar e a marca de
 * troca de versão que segura o vigia.
 *
 * Guardado em `<userData>/servico/estado.json` só como valor de partida do boot;
 * quem manda é o vigia instalado (`conferir`). Desligado por padrão: o modo mexe
 * no login da máquina e só liga quem pedir.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SERVICO_SENHA_MAX, type ServicoEstado, type ServicoResultado } from '../../shared/servico'
import type { AlvoApp, PlataformaServico, ResultadoPlataforma } from './contrato'

/** Marca de troca mais velha que isto não segura mais o vigia (a troca travou ou o instalador sumiu). */
export const MARCA_TROCA_MAX_MS = 15 * 60_000

export const SERVICO_NAO_WINDOWS = 'O modo serviço existe no Windows e no Linux. Neste sistema ele não está disponível.'

export interface ModoServicoDeps {
  /** `<userData>/servico`. */
  pasta: string
  /** null: este sistema não tem o modo. */
  plataforma: PlataformaServico | null
  alvo: () => AlvoApp
  log?: (linha: string) => void
  now?: () => number
  /** Reabre o app (a plataforma pediu: Linux troca onde os logins ficam). */
  reabrir?: () => void
}

/** O X da janela com o modo ligado só esconde; saindo de verdade (Sair, atualização), fecha. */
export function decidirFechamento(ligado: boolean, saindo: boolean): 'esconder' | 'fechar' {
  return ligado && !saindo ? 'esconder' : 'fechar'
}

export class ModoServico {
  private ligadoAgora: boolean
  private atual: ServicoEstado
  private readonly ouvintes = new Set<(estado: ServicoEstado) => void>()
  private ocupado = false
  readonly marcaTroca: string
  private readonly arquivo: string

  constructor(private readonly deps: ModoServicoDeps) {
    this.arquivo = join(deps.pasta, 'estado.json')
    this.marcaTroca = join(deps.pasta, 'troca-em-andamento')
    this.ligadoAgora = this.lerGravado()
    this.atual = deps.plataforma
      ? { situacao: this.ligadoAgora ? 'ligado' : 'desligado', sistema: deps.plataforma.sistema }
      : { situacao: 'indisponivel', motivo: SERVICO_NAO_WINDOWS }
  }

  /** Síncrono: fechar a janela, desacelerar em segundo plano, mostrar a bandeja. */
  ligado(): boolean {
    return this.ligadoAgora
  }

  ultimo(): ServicoEstado {
    return this.atual
  }

  onMudou(cb: (estado: ServicoEstado) => void): () => void {
    this.ouvintes.add(cb)
    return () => void this.ouvintes.delete(cb)
  }

  /** Boot: o app novo subiu (a troca de versão acabou), o vigia é conferido e, ligado, o reinício também. */
  async iniciar(): Promise<ServicoEstado> {
    this.limparMarcaTroca()
    const estado = await this.conferir()
    const { plataforma } = this.deps
    if (estado.situacao !== 'ligado' || !plataforma?.avisoDoReinicio) return estado
    const aviso = await plataforma.avisoDoReinicio().catch(() => null)
    return aviso ? this.mudar({ ...estado, aviso }, true) : estado
  }

  /** Antes de trocar de versão: o vigia não relança enquanto a marca for recente. */
  marcarTroca(): void {
    try {
      mkdirSync(this.deps.pasta, { recursive: true })
      writeFileSync(this.marcaTroca, String((this.deps.now ?? Date.now)()), 'utf8')
    } catch (error) {
      this.deps.log?.(`modo serviço: marca de troca não gravada (${String(error)})`)
    }
  }

  limparMarcaTroca(): void {
    try {
      rmSync(this.marcaTroca, { force: true })
    } catch {
      /* fica para o vigia ignorar pela idade */
    }
  }

  async estado(renovar: boolean): Promise<ServicoEstado> {
    return renovar ? this.conferir() : this.atual
  }

  /** O estado real: o que o vigia instalado diz, não só o que foi gravado (checagem pós-reinício). */
  async conferir(): Promise<ServicoEstado> {
    const { plataforma } = this.deps
    if (!plataforma) return this.atual
    const motivo = await plataforma.indisponivel().catch((error: unknown) => `Não deu para conferir o sistema: ${String(error)}`)
    if (motivo) return this.mudar({ situacao: 'indisponivel', motivo }, false)
    const s = await plataforma.situacao().catch(() => ({ instalado: false, rodando: false }))
    const gravado = this.lerGravado()
    // O aviso do reinício fica até o próximo boot (a tela de Configurações confere de novo ao abrir).
    if (s.instalado && s.rodando) return this.mudar({ situacao: 'ligado', ...(this.atual.aviso ? { aviso: this.atual.aviso } : {}) }, true)
    if (s.instalado) {
      return this.mudar({ situacao: 'quebrado', motivo: 'O vigia está instalado, mas parado. Desligue e ligue o modo serviço de novo.' }, true)
    }
    if (gravado) {
      return this.mudar(
        { situacao: 'quebrado', motivo: 'O vigia foi removido fora do app. Desligue para limpar o que sobrou, ou ligue de novo.' },
        false
      )
    }
    return this.mudar({ situacao: 'desligado' }, false)
  }

  async ligar(senha: unknown): Promise<ServicoResultado> {
    const pedeSenha = this.deps.plataforma?.sistema !== 'linux'
    if (typeof senha !== 'string' || (pedeSenha && !senha.length) || senha.length > SERVICO_SENHA_MAX) {
      return this.resposta(false, 'Digite a senha da sua conta do Windows.')
    }
    return this.exclusivo(async (plataforma) => {
      const r: ResultadoPlataforma = await plataforma
        .ligar(senha, this.deps.alvo())
        .catch((error: unknown) => ({ ok: false, mensagem: `Falhou: ${String(error)}` }))
      if (!r.ok) {
        await this.conferir()
        return this.resposta(false, r.mensagem, 'cancelado' in r ? r.cancelado : undefined)
      }
      this.gravar(true)
      this.mudar({ situacao: 'ligado' }, true)
      if (r.reabrir) this.deps.reabrir?.()
      return this.resposta(true, r.mensagem)
    })
  }

  async desligar(): Promise<ServicoResultado> {
    return this.exclusivo(async (plataforma) => {
      const r = await plataforma.desligar().catch((error: unknown) => ({ ok: false, mensagem: `Falhou: ${String(error)}` }))
      if (!r.ok) {
        await this.conferir()
        return this.resposta(false, r.mensagem, 'cancelado' in r ? r.cancelado : undefined)
      }
      this.gravar(false)
      this.mudar({ situacao: 'desligado' }, false)
      return this.resposta(true, r.mensagem)
    })
  }

  private async exclusivo(fazer: (p: PlataformaServico) => Promise<ServicoResultado>): Promise<ServicoResultado> {
    const { plataforma } = this.deps
    if (!plataforma) return this.resposta(false, SERVICO_NAO_WINDOWS)
    if (this.ocupado) return this.resposta(false, 'Já há um pedido do modo serviço em andamento. Espere ele terminar.')
    this.ocupado = true
    try {
      return await fazer(plataforma)
    } finally {
      this.ocupado = false
    }
  }

  private resposta(ok: boolean, mensagem: string, cancelado?: boolean): ServicoResultado {
    return { ok, mensagem, estado: this.atual, ...(cancelado ? { cancelado: true } : {}) }
  }

  private mudar(semSistema: ServicoEstado, ligado: boolean): ServicoEstado {
    const sistema = this.deps.plataforma?.sistema
    const estado: ServicoEstado = sistema ? { ...semSistema, sistema } : semSistema
    const mudou =
      this.ligadoAgora !== ligado || this.atual.situacao !== estado.situacao || this.atual.motivo !== estado.motivo || this.atual.aviso !== estado.aviso
    this.ligadoAgora = ligado
    this.atual = estado
    if (mudou) {
      this.deps.log?.(`modo serviço: ${estado.situacao}${estado.motivo ? ` (${estado.motivo})` : ''}`)
      for (const cb of this.ouvintes) {
        try {
          cb(estado)
        } catch {
          /* um ouvinte quebrado não derruba os outros */
        }
      }
    }
    return estado
  }

  private lerGravado(): boolean {
    try {
      const v = JSON.parse(readFileSync(this.arquivo, 'utf8')) as { ligado?: unknown }
      return v.ligado === true
    } catch {
      return false
    }
  }

  private gravar(ligado: boolean): void {
    try {
      if (!ligado) {
        rmSync(this.arquivo, { force: true })
        return
      }
      mkdirSync(this.deps.pasta, { recursive: true })
      writeFileSync(this.arquivo, JSON.stringify({ ligado: true, desde: (this.deps.now ?? Date.now)() }), 'utf8')
    } catch (error) {
      this.deps.log?.(`modo serviço: estado não gravado (${String(error)})`)
    }
  }
}
