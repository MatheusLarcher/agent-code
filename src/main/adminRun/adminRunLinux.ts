import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { EstadoAdminSemSenha, ResultadoAdminSemSenha } from '../../shared/linuxSistema'
import { capOutput, defaultExec, timeoutDe, type AdminExec, type AdminRunInput, type AdminRunReply } from './limites'

export type { EstadoAdminSemSenha, ResultadoAdminSemSenha } from '../../shared/linuxSistema'

/**
 * Administrador no Linux por polkit, sem mexer no sudoers. O pacote instala o
 * ajudante (`resources/linux/admin/admin-helper`, dono root) e a ação polkit dele
 * (padrão: senha toda vez). `pkexec ajudante run <script>` roda um script bash
 * como root e devolve a saída. O interruptor "acesso de administrador" chama
 * `enable/disable <uid>`: o ajudante grava/apaga uma regra polkit que libera SÓ
 * esta ação, SÓ para quem ligou, SÓ em sessão local e ativa. O estado mostrado
 * vem do próprio polkit (`pkcheck`), não de configuração salva.
 */

export const ADMIN_HELPER_PATH = '/usr/lib/agent-code/admin-helper'
export const ADMIN_POLKIT_ACTION = 'com.larchertech.agentcode.admin'
/** pkexec: 126 = diálogo da senha fechado/negado; 127 = não autenticou. */
export const PKEXEC_DISMISSED_EXITS: readonly number[] = [126, 127]

export interface LinuxAdminDeps {
  exec: AdminExec
  tmpRoot: string
  helperExists: () => boolean
  /** Uid de quem roda o app (`process.getuid`). */
  uid: () => number
  /** O processo cujo direito o `pkcheck` confere (o do app). */
  pid: number
  esperar?: (ms: number) => Promise<void>
  /**
   * O processo foi aberto com `no_new_privs` (ex.: lançado de dentro de uma
   * sandbox)? Aí o pkexec não consegue elevar e sai com 127 sem abrir diálogo
   * nenhum, o que antes virava um falso "o usuário recusou a senha".
   */
  semNovosPrivilegios?: () => boolean
}

/** Lê `NoNewPrivs` de /proc/self/status (falha de leitura = não bloqueado). */
export function lerSemNovosPrivilegios(): boolean {
  try {
    return /^NoNewPrivs:\s*1\s*$/m.test(readFileSync('/proc/self/status', 'utf8'))
  } catch {
    return false
  }
}

export function linuxAdminDeps(): LinuxAdminDeps {
  return {
    exec: defaultExec,
    tmpRoot: tmpdir(),
    helperExists: () => existsSync(ADMIN_HELPER_PATH),
    uid: () => (typeof process.getuid === 'function' ? process.getuid() : -1),
    pid: process.pid,
    semNovosPrivilegios: lerSemNovosPrivilegios
  }
}

const BLOQUEADO =
  'Este Agent Code foi aberto num modo que bloqueia qualquer acesso de administrador (o sistema não deixa ' +
  'elevar, nem com senha). O usuário NÃO recusou nada e nenhuma janela de senha apareceu. Peça a ele para ' +
  'fechar o Agent Code e abrir de novo pelo menu do sistema; depois disso, tente outra vez.'

const SEM_AJUDANTE =
  'O ajudante de administrador do Agent Code não está instalado neste Linux (ele vem no pacote .deb). ' +
  'Sem ele não dá para rodar como administrador daqui; peça ao usuário para reinstalar o Agent Code pelo pacote.'

const recusou = (code: number | null): boolean => code !== null && PKEXEC_DISMISSED_EXITS.includes(code)

export async function runAsAdminLinux(input: AdminRunInput, deps: LinuxAdminDeps): Promise<AdminRunReply> {
  if (!deps.helperExists()) return { ok: false, text: SEM_AJUDANTE }
  if (deps.semNovosPrivilegios?.()) return { ok: false, text: BLOQUEADO }
  const timeoutS = timeoutDe(input)
  // Pasta 0700 do usuário: o ajudante confere que o script é arquivo comum, não é link e é dele.
  const dir = await mkdtemp(join(deps.tmpRoot, 'agent-code-admin-'))
  const scriptPath = join(dir, 'script.sh')
  try {
    await writeFile(scriptPath, input.script, { encoding: 'utf8', mode: 0o600 })
    const r = await deps.exec('pkexec', [ADMIN_HELPER_PATH, 'run', scriptPath], timeoutS * 1000)
    const output = r.stdout ?? ''
    if (r.timedOut) {
      // O processo root não pode ser encerrado daqui (sem permissão): pode seguir rodando.
      return { ok: false, text: `Tempo esgotado (${timeoutS} s). O script pode continuar rodando como administrador. Saída até agora:\n${capOutput(output)}` }
    }
    if (recusou(r.code)) {
      return { ok: false, text: 'O usuário recusou a senha de administrador do sistema. Não tente de novo sem ele pedir; pergunte como prefere seguir.' }
    }
    if (r.code !== 0) {
      return { ok: false, text: `Não foi possível rodar como administrador: ${r.stderr.trim() || `código ${r.code}`}` }
    }
    return { ok: true, text: capOutput(output) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** O estado REAL: o polkit libera a ação sem pedir senha? (pkcheck 0 = sim; 1/2 = não). */
export async function lerAdminSemSenha(deps: LinuxAdminDeps): Promise<EstadoAdminSemSenha> {
  if (!deps.helperExists()) return 'indisponivel'
  const r = await deps.exec('pkcheck', ['--action-id', ADMIN_POLKIT_ACTION, '--process', String(deps.pid)], 10_000)
  if (r.code === 0) return 'ligado'
  if (r.code === 1 || r.code === 2) return 'desligado'
  return 'indisponivel'
}

/** Liga/desliga o acesso sem senha (uma elevação COM senha grava ou apaga a regra) e relê o estado real. */
export async function definirAdminSemSenha(ligar: boolean, deps: LinuxAdminDeps): Promise<ResultadoAdminSemSenha> {
  if (!deps.helperExists()) return { ok: false, estado: 'indisponivel', mensagem: 'O ajudante de administrador não está instalado. Reinstale o Agent Code pelo pacote.' }
  const uid = deps.uid()
  if (!Number.isSafeInteger(uid) || uid <= 0) {
    return { ok: false, estado: await lerAdminSemSenha(deps), mensagem: 'Só dá para ligar para um usuário comum (não para o root).' }
  }
  if (deps.semNovosPrivilegios?.()) {
    return { ok: false, estado: await lerAdminSemSenha(deps), mensagem: 'O Agent Code foi aberto num modo que bloqueia o acesso de administrador. Feche e abra de novo pelo menu do sistema.' }
  }
  const r = await deps.exec('pkexec', [ADMIN_HELPER_PATH, ligar ? 'enable' : 'disable', String(uid)], 120_000)
  if (recusou(r.code)) {
    return { ok: false, cancelado: true, estado: await lerAdminSemSenha(deps), mensagem: 'Senha cancelada. Nada mudou.' }
  }
  if (r.code !== 0) {
    return { ok: false, estado: await lerAdminSemSenha(deps), mensagem: r.stderr.trim() || `O sistema recusou (código ${r.code}).` }
  }
  // O polkit relê as regras ao ver o arquivo mudar: dá um instante antes de desistir.
  const esperar = deps.esperar ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)))
  const alvo: EstadoAdminSemSenha = ligar ? 'ligado' : 'desligado'
  let estado = await lerAdminSemSenha(deps)
  for (let i = 0; i < 5 && estado !== alvo; i++) {
    await esperar(300)
    estado = await lerAdminSemSenha(deps)
  }
  if (estado !== alvo) return { ok: false, estado, mensagem: 'O sistema não confirmou a mudança. Tente de novo.' }
  return { ok: true, estado, mensagem: ligar ? 'Acesso de administrador ligado.' : 'Acesso de administrador desligado.' }
}
