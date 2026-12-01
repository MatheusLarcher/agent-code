import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { posix } from 'node:path'
import { promisify } from 'node:util'

/**
 * Linux: o comando do navegador padrão a partir do `.desktop` que o
 * `xdg-settings get default-web-browser` aponta (ex.: `firefox.desktop`). O
 * `.desktop` é procurado nas pastas de aplicativos do XDG e a linha `Exec=` vira
 * programa + argumentos, com o %u/%U/%f/%F trocado pela url. Sem shell: nada da
 * url é interpretado.
 */

const run = promisify(execFile)

export interface DesktopCommand {
  exe: string
  args: string[]
}

/** Pastas onde o `.desktop` pode estar, na ordem de prioridade do XDG. */
export function desktopEntryDirs(env: NodeJS.ProcessEnv, home: string): string[] {
  const dataHome = env['XDG_DATA_HOME']?.trim().startsWith('/') ? env['XDG_DATA_HOME']!.trim() : posix.join(home, '.local', 'share')
  const dataDirs = (env['XDG_DATA_DIRS']?.trim() || '/usr/local/share:/usr/share').split(':').filter((d) => d.startsWith('/'))
  const all = [dataHome, ...dataDirs, '/var/lib/flatpak/exports/share', posix.join(home, '.local', 'share', 'flatpak', 'exports', 'share')]
  return [...new Set(all.map((d) => posix.join(d, 'applications')))]
}

/** A linha `Exec=` do grupo `[Desktop Entry]` (ignora as de `[Desktop Action …]`). */
export function parseDesktopExec(content: string): string | null {
  let inMain = false
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) {
      inMain = line === '[Desktop Entry]'
      continue
    }
    if (inMain && line.startsWith('Exec=')) return line.slice(5).trim() || null
  }
  return null
}

/** Divide o `Exec=` em argumentos (aspas duplas com \" \\ \` \$ escapados, como manda a especificação). */
export function splitExec(exec: string): string[] {
  const out: string[] = []
  let cur = ''
  let has = false
  let quoted = false
  for (let i = 0; i < exec.length; i++) {
    const c = exec[i]
    if (quoted) {
      if (c === '\\' && i + 1 < exec.length && '"`$\\'.includes(exec[i + 1])) cur += exec[++i]
      else if (c === '"') quoted = false
      else cur += c
    } else if (c === '"') {
      quoted = true
      has = true
    } else if (c === ' ' || c === '\t') {
      if (has || cur) out.push(cur)
      cur = ''
      has = false
    } else cur += c
  }
  if (has || cur) out.push(cur)
  return out
}

/** `Exec=` → programa + args: %u/%U/%f/%F viram a url, %% vira %, os outros códigos somem. Sem código, a url vai no fim. */
export function buildDesktopCommand(exec: string, url: string): DesktopCommand | null {
  const tokens = splitExec(exec)
  if (!tokens.length) return null
  let placed = false
  const args: string[] = []
  for (const token of tokens.slice(1)) {
    if (/^%[uUfF]$/.test(token)) {
      if (!placed) args.push(url)
      placed = true
      continue
    }
    if (/^%[a-zA-Z]$/.test(token)) continue
    args.push(token.replace(/%([uUfF])/g, () => ((placed = true), url)).replace(/%[a-zA-Z]/g, '').replace(/%%/g, '%'))
  }
  if (!placed) args.push(url)
  return { exe: tokens[0], args }
}

/** Só aceita um nome de `.desktop` simples (sem barra nem `..`). */
export function validDesktopId(id: string): string | null {
  const t = id.trim()
  return /^[\w.+-]+\.desktop$/.test(t) && !t.includes('..') ? t : null
}

export interface LinuxBrowserDeps {
  env: NodeJS.ProcessEnv
  home: string
  /** `xdg-settings get default-web-browser`; null se não houver. */
  defaultBrowserId: () => Promise<string | null>
  readFile: (path: string) => Promise<string>
}


/** O comando do navegador padrão para `url`; null quando não dá para descobrir (quem chama cai no openExternal). */
export async function linuxBrowserCommand(url: string, deps: LinuxBrowserDeps): Promise<DesktopCommand | null> {
  const id = validDesktopId((await deps.defaultBrowserId().catch(() => null)) ?? '')
  if (!id) return null
  for (const dir of desktopEntryDirs(deps.env, deps.home)) {
    const content = await deps.readFile(posix.join(dir, id)).catch(() => null)
    if (content === null) continue
    const exec = parseDesktopExec(content)
    return exec ? buildDesktopCommand(exec, url) : null
  }
  return null
}

/** As dependências reais: `xdg-settings` (pacote xdg-utils) e o disco. */
export function linuxBrowserDeps(env: NodeJS.ProcessEnv, home: string): LinuxBrowserDeps {
  return {
    env,
    home,
    defaultBrowserId: async () => (await run('xdg-settings', ['get', 'default-web-browser'], { timeout: 5_000 })).stdout.trim() || null,
    readFile: (p) => readFile(p, 'utf8')
  }
}
