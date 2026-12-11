/**
 * Modo serviço no Linux (KDE e GNOME; card `dec-linux-login-automatico`): o que o
 * Windows faz com o vigia .NET, aqui com peças do próprio Linux:
 * - login automático no GDM/SDDM/Plasma Login (UMA confirmação de administrador, pelo
 *   ajudante que já vem no pacote — adminRunLinux.ts);
 * - bloqueio da tela logo no login (autostart com `loginctl lock-session`);
 * - unidade systemd DO USUÁRIO (`Restart=always`) com o vigia em bash, que abre o
 *   app se não houver um e reaplica a prioridade;
 * - prioridade por um ajudante root (resources/linux/servico) liberado por polkit só
 *   para esta conta;
 * - logins do app fora do chaveiro (linuxSegredos.ts), com o app reabrindo em seguida.
 * Nada disso entra no `afterInstall` do .deb: tudo nasce ao ligar e some ao desligar.
 */
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { posix } from 'node:path'

// Só roda no Linux: caminhos sempre com '/', também nos testes feitos no Windows.
const { dirname, join } = posix
import { ADMIN_HELPER_PATH, runAsAdminLinux, linuxAdminDeps } from '../adminRun/adminRunLinux'
import type { AdminRunReply } from '../adminRun/adminRun'
import type { AlvoApp, PlataformaServico, ResultadoPlataforma, SituacaoVigia } from './contrato'
import {
  AJUDANTE_PRIORIDADE, CONF_SERVICO, DESLIGADO_OK, LIGADO_OK, POLITICA_PRIORIDADE, UNIDADE, arquivoConfDir, arquivosConfigDm, conteudoConf,
  conteudoConfDir, desktopBloquear, editarGdm, gerenciadorDoServico, lerChavesGdm, nomeDeUsuarioValido, regraPolkit,
  regraPolkitArquivo, scriptBloquear, scriptDesligarSistema, scriptLigarSistema, scriptVigia, unidadeSystemd, usuarioAutologin,
  type ArquivoSistema, type ChavesGdm, type Gerenciador
} from './linuxArquivos'

export interface Exec {
  code: number | null
  stdout: string
}

export interface LinuxDeps {
  admin: (script: string, motivo: string) => Promise<AdminRunReply>
  /** Roda um comando como o usuário (systemctl --user, pkexec do ajudante, loginctl). */
  rodar: (cmd: string, args: string[]) => Promise<Exec>
  ler: (arquivo: string) => string | null
  gravar: (arquivo: string, conteudo: string, modo: number) => void
  apagar: (arquivo: string) => void
  existe: (arquivo: string) => boolean
  /** Nomes dos arquivos de uma pasta ([] se ela não existe). */
  listar: (pasta: string) => string[]
  /** Alvo do link `display-manager.service` (null = não há). */
  gerenciadorAlvo: () => string | null
  usuario: () => { nome: string; uid: number }
  home: string
  /** O ajudante de prioridade e a ação polkit dele, como vieram no pacote. */
  recursos: () => { ajudante: string; politica: string } | null
  /** `<userData>/servico`: onde fica o valor anterior do GDM. */
  pastaServico: string
  /** Troca os logins para fora do chaveiro (ida) ou marca a volta (desligar). */
  segredos: { ida: () => Promise<{ ok: boolean; mensagem?: string }>; voltar: () => void }
  /** Pid do processo principal deste app (a saída de emergência normaliza a árvore dele). */
  pid: number
  bootId: () => string | null
  uptimeS: () => number
}

interface EstadoLinux {
  gerenciador?: Gerenciador
  gdmArquivo?: string
  gdmAntes?: ChavesGdm
  bootConferido?: string
  /** O Linux pedia senha antes do modo serviço: só então a tela é bloqueada após o login automático. */
  bloquearNoLogin?: boolean
}

const ESTADO = 'linux-estado.json'

export class PlataformaLinux implements PlataformaServico {
  readonly sistema = 'linux' as const

  constructor(private readonly deps: LinuxDeps) {}

  private get pastaUsuario(): string {
    return join(this.deps.home, '.local', 'share', 'agent-code', 'servico')
  }

  private get unidade(): string {
    return join(this.deps.home, '.config', 'systemd', 'user', UNIDADE)
  }

  private get autostart(): string {
    return join(this.deps.home, '.config', 'autostart', 'agent-code-bloquear.desktop')
  }

  gerenciador(): Gerenciador | null {
    return gerenciadorDoServico(this.deps.gerenciadorAlvo())
  }

  async indisponivel(): Promise<string | null> {
    if (!this.deps.existe(ADMIN_HELPER_PATH) || !this.deps.recursos()) {
      return 'O modo serviço precisa do Agent Code instalado pelo pacote .deb. Reinstale pelo pacote para usar.'
    }
    if (!nomeDeUsuarioValido(this.deps.usuario().nome)) return 'O modo serviço não funciona com esta conta (o nome dela é fora do padrão do Linux).'
    if (this.gerenciador() || this.deps.existe(this.unidade)) return null
    const alvo = this.deps.gerenciadorAlvo()
    const nome = alvo ? alvo.split('/').pop()?.replace(/\.service$/, '') : null
    return `Este Linux usa ${nome ? `o gerenciador de login "${nome}"` : 'um gerenciador de login que não reconhecemos'}, e o modo serviço só sabe fazer o login automático no GDM (GNOME) e no SDDM ou Plasma Login (KDE). Nada foi mudado.`
  }

  async situacao(): Promise<SituacaoVigia> {
    const instalado = this.deps.existe(this.unidade) || this.deps.existe(CONF_SERVICO)
    if (!instalado) return { instalado: false, rodando: false }
    const r = await this.deps.rodar('systemctl', ['--user', 'is-active', UNIDADE])
    return { instalado: true, rodando: r.stdout.trim() === 'active' && this.deps.existe(CONF_SERVICO) }
  }

  async ligar(_senha: string, alvo: AlvoApp): Promise<ResultadoPlataforma> {
    const motivo = await this.indisponivel()
    if (motivo) return { ok: false, mensagem: motivo }
    const g = this.gerenciador()
    if (!g) return { ok: false, mensagem: 'Gerenciador de login não reconhecido. Nada foi mudado.' }
    const { nome, uid } = this.deps.usuario()
    const recursos = this.deps.recursos()!
    const arquivos: ArquivoSistema[] = []
    const estado: EstadoLinux = { ...this.lerEstado(), gerenciador: g }
    // Lido antes de gravar o nosso arquivo (e, no GDM, pelo valor guardado do primeiro ligar).
    const confAntes = g === 'gdm' ? null : usuarioAutologin(arquivosConfigDm(g, this.deps.listar).map((a) => this.deps.ler(a) ?? ''))
    if (g === 'gdm') {
      const arquivo = this.arquivoGdm()
      const atual = this.deps.ler(arquivo) ?? ''
      // Ligar de novo por cima não perde o valor de antes do primeiro ligar.
      if (!estado.gdmAntes || estado.gdmArquivo !== arquivo) estado.gdmAntes = lerChavesGdm(atual)
      estado.gdmArquivo = arquivo
      arquivos.push({ destino: arquivo, modo: '0644', conteudo: editarGdm(atual, { AutomaticLoginEnable: 'True', AutomaticLogin: nome }) })
    } else arquivos.push({ destino: arquivoConfDir(g), modo: '0644', conteudo: conteudoConfDir(nome) })
    const jaEntravaSozinho = g === 'gdm'
      ? /^true$/i.test(estado.gdmAntes?.AutomaticLoginEnable ?? '') && estado.gdmAntes?.AutomaticLogin === nome
      : confAntes === nome
    estado.bloquearNoLogin = !jaEntravaSozinho
    arquivos.push(
      { destino: AJUDANTE_PRIORIDADE, modo: '0755', conteudo: recursos.ajudante },
      { destino: POLITICA_PRIORIDADE, modo: '0644', conteudo: recursos.politica },
      { destino: CONF_SERVICO, modo: '0644', conteudo: conteudoConf({ usuario: nome, uid, exe: alvo.exe, pastasAlta: alvo.pastasAlta }) },
      { destino: regraPolkitArquivo(uid), modo: '0644', conteudo: regraPolkit(nome) }
    )
    this.gravarEstado(estado)
    const r = await this.deps.admin(scriptLigarSistema(arquivos), 'Ligar o modo serviço: login automático e prioridade do Agent Code.')
    if (!r.ok || !r.text.includes(LIGADO_OK)) {
      if (!r.ok && /recusou a senha/i.test(r.text)) return { ok: false, cancelado: true, mensagem: 'Senha de administrador cancelada. Nada mudou.' }
      await this.desfazerSistemaSilencioso()
      return { ok: false, mensagem: `Não foi possível ligar o modo serviço: ${resumo(r.text)}` }
    }
    try {
      this.gravarArquivosDoUsuario(alvo, estado.bloquearNoLogin !== false)
      await this.systemctl(['daemon-reload'])
      await this.systemctl(['enable', '--now', UNIDADE])
    } catch (error) {
      await this.desligar()
      return { ok: false, mensagem: `O vigia não subiu (${String(error instanceof Error ? error.message : error)}). Nada ficou ligado.` }
    }
    const s = await this.deps.segredos.ida()
    if (!s.ok) {
      await this.desligar()
      return { ok: false, mensagem: `Não deu para guardar seus logins fora do chaveiro (${s.mensagem ?? 'sem detalhes'}). Nada ficou ligado e nenhum login foi perdido.` }
    }
    return {
      ok: true,
      reabrir: true,
      mensagem: `Modo serviço ligado. O Agent Code vai reabrir em instantes para guardar seus logins fora do chaveiro. Quando o PC ligar, o Linux entra sozinho na sua conta, ${estado.bloquearNoLogin ? 'bloqueia a tela' : 'sem bloquear a tela (já entrava direto antes)'} e abre o app.${s.mensagem ? ` ${s.mensagem}` : ''}`
    }
  }

  async desligar(): Promise<ResultadoPlataforma> {
    // 1) O que não pede senha: o vigia para, a prioridade volta ao normal, os arquivos do usuário somem.
    await this.systemctl(['disable', '--now', UNIDADE]).catch(() => undefined)
    if (this.deps.existe(AJUDANTE_PRIORIDADE)) await this.deps.rodar('pkexec', [AJUDANTE_PRIORIDADE, 'normal', String(this.deps.pid)])
    for (const arquivo of [this.unidade, this.autostart, join(this.pastaUsuario, 'vigia.sh'), join(this.pastaUsuario, 'bloquear.sh')]) this.deps.apagar(arquivo)
    await this.systemctl(['daemon-reload']).catch(() => undefined)
    this.deps.segredos.voltar()
    // 2) O do sistema: UMA confirmação de administrador.
    if (!this.temAlgoNoSistema()) return this.desligado()
    const r = await this.deps.admin(this.scriptDesligar(), 'Desligar o modo serviço: tirar o login automático e a prioridade.')
    if (!r.ok || !r.text.includes(DESLIGADO_OK)) {
      const parcial = 'A prioridade voltou ao normal e o app não reabre mais sozinho, mas o login automático continua ligado.'
      if (!r.ok && /recusou a senha/i.test(r.text)) return { ok: false, cancelado: true, mensagem: `${parcial} Desligue de novo e confirme a senha de administrador para tirar.` }
      return { ok: false, mensagem: `${parcial} ${resumo(r.text)}` }
    }
    return this.desligado()
  }

  /**
   * Primeiro início depois de um reinício: o login automático funcionou? Sessão aberta
   * mais de 3 min depois do boot = alguém digitou a senha. Um aviso por boot.
   */
  async avisoDoReinicio(): Promise<string | null> {
    const boot = this.deps.bootId()
    const estado = this.lerEstado()
    if (!boot || estado.bootConferido === boot) return null
    this.gravarEstado({ ...estado, bootConferido: boot })
    if (this.deps.uptimeS() > 20 * 60) return null
    if (!this.loginAutomaticoNoLugar(estado)) {
      return 'O login automático foi desfeito fora do Agent Code (o arquivo do gerenciador de login mudou). Desligue e ligue o modo serviço de novo.'
    }
    const { uid } = this.deps.usuario()
    const sessao = (await this.deps.rodar('loginctl', ['show-user', String(uid), '-p', 'Display', '--value'])).stdout.trim()
    if (!sessao) return null
    const us = Number((await this.deps.rodar('loginctl', ['show-session', sessao, '-p', 'TimestampMonotonic', '--value'])).stdout.trim())
    if (!Number.isFinite(us) || us <= 3 * 60 * 1_000_000) return null
    return 'Neste reinício o Linux não entrou sozinho na sua conta: alguém precisou digitar a senha. O login automático pode não funcionar nesta versão do sistema (acontece com o GDM em algumas versões do Ubuntu).'
  }

  private loginAutomaticoNoLugar(estado: EstadoLinux): boolean {
    if (estado.gerenciador === 'gdm') {
      const chaves = lerChavesGdm(this.deps.ler(estado.gdmArquivo ?? this.arquivoGdm()) ?? '')
      return /^true$/i.test(chaves.AutomaticLoginEnable ?? '') && chaves.AutomaticLogin === this.deps.usuario().nome
    }
    if (estado.gerenciador) return this.deps.existe(arquivoConfDir(estado.gerenciador))
    return true
  }

  private desligado(): ResultadoPlataforma {
    const estado = this.lerEstado()
    this.gravarEstado({ bootConferido: estado.bootConferido })
    return {
      ok: true,
      mensagem: 'Modo serviço desligado. O Linux volta a pedir a senha ao ligar, a prioridade volta ao normal e seus logins voltam ao chaveiro na próxima vez que o Agent Code abrir.'
    }
  }

  private temAlgoNoSistema(): boolean {
    const estado = this.lerEstado()
    const { uid } = this.deps.usuario()
    return [CONF_SERVICO, AJUDANTE_PRIORIDADE, POLITICA_PRIORIDADE, regraPolkitArquivo(uid)].some((a) => this.deps.existe(a)) ||
      (estado.gerenciador !== undefined && estado.gerenciador !== 'gdm' && this.deps.existe(arquivoConfDir(estado.gerenciador))) ||
      (estado.gerenciador === 'gdm' && this.loginAutomaticoNoLugar(estado))
  }

  private scriptDesligar(): string {
    const estado = this.lerEstado()
    const { uid } = this.deps.usuario()
    const apagar = [AJUDANTE_PRIORIDADE, POLITICA_PRIORIDADE, CONF_SERVICO, regraPolkitArquivo(uid), arquivoConfDir('sddm'), arquivoConfDir('plasmalogin')]
    const gravar: ArquivoSistema[] = []
    const arquivo = estado.gdmArquivo ?? (this.gerenciador() === 'gdm' ? this.arquivoGdm() : null)
    const atual = arquivo ? this.deps.ler(arquivo) : null
    if (arquivo && atual !== null) {
      // Sem o valor de antes (estado perdido): desliga e tira o usuário, que é o seguro.
      const antes = estado.gdmAntes ?? { AutomaticLoginEnable: 'False', AutomaticLogin: null }
      const devolvido = editarGdm(atual, antes)
      if (devolvido !== atual) gravar.push({ destino: arquivo, modo: '0644', conteudo: devolvido })
    }
    return scriptDesligarSistema({ gravar, apagar })
  }

  private async desfazerSistemaSilencioso(): Promise<void> {
    if (this.temAlgoNoSistema()) await this.deps.admin(this.scriptDesligar(), 'Desfazer o que ficou do modo serviço.').catch(() => undefined)
  }

  private arquivoGdm(): string {
    for (const a of ['/etc/gdm3/custom.conf', '/etc/gdm/custom.conf']) if (this.deps.existe(a)) return a
    return this.deps.existe('/etc/gdm3') ? '/etc/gdm3/custom.conf' : '/etc/gdm/custom.conf'
  }

  private gravarArquivosDoUsuario(alvo: AlvoApp, bloquearNoLogin: boolean): void {
    const vigia = join(this.pastaUsuario, 'vigia.sh')
    const bloquear = join(this.pastaUsuario, 'bloquear.sh')
    this.deps.gravar(vigia, scriptVigia(alvo), 0o700)
    this.deps.gravar(this.unidade, unidadeSystemd(vigia), 0o644)
    if (bloquearNoLogin) {
      this.deps.gravar(bloquear, scriptBloquear(), 0o700)
      this.deps.gravar(this.autostart, desktopBloquear(bloquear), 0o644)
    } else {
      this.deps.apagar(this.autostart)
      this.deps.apagar(bloquear)
    }
  }

  private async systemctl(args: string[]): Promise<void> {
    const r = await this.deps.rodar('systemctl', ['--user', ...args])
    if (r.code !== 0) throw new Error(`systemctl --user ${args.join(' ')} falhou: ${resumo(r.stdout)}`)
  }

  private lerEstado(): EstadoLinux {
    try {
      return JSON.parse(this.deps.ler(join(this.deps.pastaServico, ESTADO)) ?? '{}') as EstadoLinux
    } catch {
      return {}
    }
  }

  private gravarEstado(estado: EstadoLinux): void {
    this.deps.gravar(join(this.deps.pastaServico, ESTADO), JSON.stringify(estado), 0o600)
  }
}

const resumo = (texto: string): string => texto.replace(/\s+/g, ' ').trim().slice(-300) || 'sem detalhes'

function rodarComando(cmd: string, args: string[]): Promise<Exec> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 30_000, encoding: 'utf8' }, (error, stdout, stderr) => {
      const code = error ? (typeof (error as { code?: unknown }).code === 'number' ? ((error as { code: number }).code) : 1) : 0
      resolve({ code, stdout: `${stdout ?? ''}${code ? stderr ?? '' : ''}` })
    })
  })
}

function lerTexto(arquivo: string): string | null {
  try {
    return readFileSync(arquivo, 'utf8')
  } catch {
    return null
  }
}

/** As dependências reais (só no Linux). */
export function linuxDepsPadrao(o: {
  pastaServico: string
  recursosDir: () => string | null
  segredos: LinuxDeps['segredos']
}): LinuxDeps {
  return {
    admin: (script, motivo) => runAsAdminLinux({ script, motivo, timeout_s: 180 }, linuxAdminDeps()),
    rodar: rodarComando,
    ler: lerTexto,
    gravar: (arquivo, conteudo, modo) => {
      mkdirSync(dirname(arquivo), { recursive: true })
      writeFileSync(arquivo, conteudo, { encoding: 'utf8', mode: modo })
      chmodSync(arquivo, modo)
    },
    apagar: (arquivo) => rmSync(arquivo, { force: true }),
    existe: existsSync,
    listar: (pasta) => {
      try {
        return readdirSync(pasta)
      } catch {
        return []
      }
    },
    gerenciadorAlvo: () => {
      try {
        return readlinkSync('/etc/systemd/system/display-manager.service')
      } catch {
        return null
      }
    },
    usuario: () => ({ nome: userInfo().username, uid: typeof process.getuid === 'function' ? process.getuid() : -1 }),
    home: homedir(),
    recursos: () => {
      const dir = o.recursosDir()
      const ajudante = dir ? lerTexto(join(dir, 'prioridade-helper')) : null
      const politica = dir ? lerTexto(join(dir, 'com.larchertech.agentcode.prioridade.policy')) : null
      return ajudante && politica ? { ajudante, politica } : null
    },
    pastaServico: o.pastaServico,
    segredos: o.segredos,
    pid: process.pid,
    bootId: () => lerTexto('/proc/sys/kernel/random/boot_id')?.trim() || null,
    uptimeS: () => Number((lerTexto('/proc/uptime') ?? '0').split(' ')[0]) || 0
  }
}
