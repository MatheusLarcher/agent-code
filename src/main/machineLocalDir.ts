import { homedir } from 'node:os'
import { join, posix } from 'node:path'
import { variantProfile } from './appVariant'
import { devDataDir } from './devDataDir'

/**
 * Raiz do que é desta máquina e muda o tempo todo — os dados do PostgreSQL
 * embutido e o SQLite da configuração: `%LOCALAPPDATA%\agent-code`. Nunca a pasta
 * de dados escolhida pelo usuário (costuma ser o OneDrive, que trava e sincroniza
 * arquivo no meio da escrita) nem o `%APPDATA%` (perfil móvel). Na instância
 * isolada de desenvolvimento (`AGENT_CODE_DEV_DATA_DIR`), dentro dela. Na
 * variante Homol, `agent-code-homol` (appVariant.ts). No Linux, a pasta de dados
 * do usuário do XDG (`$XDG_DATA_HOME` ou `~/.local/share`).
 */
export function machineLocalDir(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const name = variantProfile().dirName
  const dev = devDataDir()
  if (dev) return join(dev, 'localappdata', name)
  // macOS: Application Support é o equivalente local (fora do iCloud Drive).
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', name)
  if (platform !== 'win32') return linuxDataDir(env, home, name)
  const base = env['LOCALAPPDATA']?.trim() || join(home, 'AppData', 'Local')
  return join(base, name)
}

/** XDG: `$XDG_DATA_HOME/<nome>`; vazio ou relativo (inválido pela especificação) → `~/.local/share/<nome>`. */
export function linuxDataDir(env: NodeJS.ProcessEnv, home: string, name: string): string {
  const xdg = env['XDG_DATA_HOME']?.trim()
  const base = xdg && xdg.startsWith('/') ? xdg : posix.join(home, '.local', 'share')
  return posix.join(base, name)
}
