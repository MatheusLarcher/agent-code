import type { GitInstallResult } from '../../shared/git'
import { runAsAdmin } from '../adminRun/adminRun'
import { defaultExec, type AdminExec } from '../adminRun/limites'
import type { AdminRunInput, AdminRunReply } from '../adminRun/limites'
import { findGitOutsidePath } from './gitBinary'

/**
 * "Instalar o git" da tela F.
 * - Windows: `winget install --id Git.Git -e --source winget` (o próprio
 *   instalador pede a permissão do Windows). Depois, o PATH do app aberto não
 *   muda: procura o git no caminho padrão do instalador.
 * - Linux: o gerenciador de pacotes da distribuição, pelo caminho de
 *   administrador que o app já tem (adminRun → pkexec).
 * Nunca lança.
 */

const WINGET_TIMEOUT_MS = 10 * 60_000

export const WINGET_ARGS = [
  'install', '--id', 'Git.Git', '-e', '--source', 'winget',
  '--accept-source-agreements', '--accept-package-agreements', '--silent'
]

export const LINUX_INSTALL_SCRIPT = [
  'set -e',
  'if command -v apt-get >/dev/null 2>&1; then DEBIAN_FRONTEND=noninteractive apt-get install -y git',
  'elif command -v dnf >/dev/null 2>&1; then dnf install -y git',
  'elif command -v pacman >/dev/null 2>&1; then pacman -S --noconfirm --needed git',
  'elif command -v zypper >/dev/null 2>&1; then zypper --non-interactive install git',
  'else echo "Gerenciador de pacotes não reconhecido." >&2; exit 3',
  'fi'
].join('\n')

export interface GitInstallDeps {
  platform: NodeJS.Platform
  exec: AdminExec
  runAsAdmin: (input: AdminRunInput) => Promise<AdminRunReply>
  findOutsidePath: () => string | null
}

const DEFAULT_DEPS: GitInstallDeps = {
  platform: process.platform,
  exec: defaultExec,
  runAsAdmin: (input) => runAsAdmin(input),
  findOutsidePath: () => findGitOutsidePath()
}

const FAILED = 'Não deu para instalar o git. Tente de novo ou peça ajuda ao agente.'

export async function installGit(deps: GitInstallDeps = DEFAULT_DEPS): Promise<GitInstallResult> {
  try {
    if (deps.platform === 'win32') {
      const r = await deps.exec('winget', WINGET_ARGS, WINGET_TIMEOUT_MS)
      if (r.timedOut) return { ok: false, message: 'A instalação do git demorou demais. Tente de novo.' }
      if (r.code !== 0 && !deps.findOutsidePath()) {
        if (/ENOENT|not recognized|não é reconhecido/i.test(r.stderr)) {
          return { ok: false, message: 'O instalador de programas do Windows (winget) não está disponível. Instale o git pelo site git-scm.com.' }
        }
        return { ok: false, message: FAILED }
      }
      deps.findOutsidePath()
      return { ok: true, message: 'Git instalado. Pode salvar.' }
    }
    if (deps.platform === 'linux') {
      const r = await deps.runAsAdmin({ script: LINUX_INSTALL_SCRIPT, motivo: 'Instalar o git para salvar, enviar e baixar projetos.', timeout_s: 600 })
      return r.ok ? { ok: true, message: 'Git instalado. Pode salvar.' } : { ok: false, message: FAILED }
    }
    return { ok: false, message: 'Neste sistema, instale o git pelo site git-scm.com.' }
  } catch {
    return { ok: false, message: FAILED }
  }
}
