import { spawn as nodeSpawn } from 'node:child_process'
import { access, constants as fsConstants } from 'node:fs/promises'
import type { ArmedRestart } from './appRestart'
import type { RelaunchOptions } from './appRelauncher'

/**
 * Relançamento no Linux, com o mesmo contrato do Windows (ArmedRestart):
 * `arm` só confere; `commit` solta um vigia `sh` destacado que espera ESTE
 * processo sair (60 s no máximo) e então abre o app de novo — o novo nunca
 * disputa a trava de instância única com o que está fechando. `cancel` antes do
 * commit não deixa rastro. Depois do commit o vigia já está solto (como o
 * script do Windows): o próximo fechamento abre o app de novo.
 */

/** O vigia: $1 = pid, $2 = limite em décimos de segundo, resto = comando. Sem interpolar nada. */
export const LINUX_RELAUNCH_WATCHER = [
  'pid=$1; limite=$2; shift 2; i=0',
  'while kill -0 "$pid" 2>/dev/null; do',
  '  i=$((i+1)); [ "$i" -gt "$limite" ] && exit 1',
  '  sleep 0.1',
  'done',
  'exec "$@"'
].join('\n')

/** Variáveis do AppImage em execução: a cópia nova monta a dela. */
const VARIAVEIS_DO_APPIMAGE = ['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD']

export interface LinuxRelaunchDeps {
  spawn: typeof nodeSpawn
  executavel: (path: string) => Promise<boolean>
  env: NodeJS.ProcessEnv
}

const DEPS: LinuxRelaunchDeps = {
  spawn: nodeSpawn,
  executavel: (p) => access(p, fsConstants.X_OK).then(() => true, () => false),
  env: process.env
}

export async function armLinuxRelauncher(options: RelaunchOptions, deps: LinuxRelaunchDeps = DEPS): Promise<ArmedRestart> {
  if (!options.packaged) throw new Error('No Linux o reinício automático só existe no app instalado; em desenvolvimento, feche e abra de novo.')
  if (!options.createdAt || !Number.isSafeInteger(options.pid) || options.pid < 1) throw new Error('Identidade do processo não verificável.')
  const launch = options.appImage?.trim() || options.executable
  if (!launch.startsWith('/') || !(await deps.executavel(launch))) throw new Error(`Executável do app não encontrado para relançar: ${launch}`)
  let estado: 'armado' | 'cancelado' | 'confirmado' = 'armado'
  return {
    cancel: async () => {
      if (estado === 'armado') estado = 'cancelado'
    },
    commit: async () => {
      if (estado !== 'armado') throw new Error('Relançamento já cancelado ou confirmado.')
      const env = { ...deps.env }
      for (const nome of VARIAVEIS_DO_APPIMAGE) delete env[nome]
      const child = deps.spawn('/bin/sh', ['-c', LINUX_RELAUNCH_WATCHER, 'agent-code-restart', String(options.pid), '600', launch], {
        detached: true,
        stdio: 'ignore',
        env
      })
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', () => resolve())
        child.once('error', reject)
      })
      child.unref()
      estado = 'confirmado'
    }
  }
}
