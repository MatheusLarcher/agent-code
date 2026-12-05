import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeGitRemote } from '../persistence/projectIdentity'
import { runGit, type GitRunner } from '../po/poGit'
import { gitBinary } from './gitBinary'
import { withGitCredential } from './gitCredential'

/**
 * Copiar um repositório para esta máquina (clonar) sem nunca escrever por cima
 * de nada: o nome vira pasta só depois de validado; pasta existente com o mesmo
 * `origin` é reaproveitada; outra coisa ganha `-2`, `-3`…
 */

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i
const MAX_SUFFIX = 50

/** Nome de repositório que pode virar nome de pasta (Windows e Linux). */
export function safeRepoDirName(name: unknown): string | null {
  if (typeof name !== 'string' || name.length < 1 || name.length > 100) return null
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return null
  if (name.startsWith('.') || /[. ]$/.test(name) || WINDOWS_RESERVED.test(name)) return null
  return name
}

export type CloneTarget = { kind: 'new'; path: string } | { kind: 'existing'; path: string }

/** `<root>/<nome>`, `<root>/<nome>-2`…: a primeira livre ou a que já é o mesmo repositório. */
export async function resolveCloneTarget(root: string, name: string, cloneUrl: string, run: GitRunner = runGit): Promise<CloneTarget | null> {
  const wanted = normalizeGitRemote(cloneUrl)
  for (let i = 1; i <= MAX_SUFFIX; i++) {
    const path = join(root, i === 1 ? name : `${name}-${i}`)
    if (!existsSync(path)) return { kind: 'new', path }
    if (!existsSync(join(path, '.git'))) continue
    const origin = (await run(path, ['remote', 'get-url', 'origin']).catch(() => '')).trim()
    if (origin && normalizeGitRemote(origin) === wanted) return { kind: 'existing', path }
  }
  return null
}

export interface CloneProgress { percent: number }
export interface CloneOptions {
  root: string
  name: string
  url: string
  token: string | null
  signal?: AbortSignal
  onProgress?: (p: CloneProgress) => void
  run?: GitRunner
}
export type CloneResult =
  | { ok: true; path: string; existed: boolean }
  | { ok: false; reason: 'invalid-name' | 'no-room' | 'canceled' | 'failed' }

/** `Receiving objects: 62%` → 0–90; `Resolving deltas: 50%` → 90–100. */
export function progressFromGit(line: string): number | null {
  const m = line.match(/(Receiving objects|Resolving deltas):\s+(\d{1,3})%/)
  if (!m) return null
  const pct = Math.min(100, Number(m[2]))
  return m[1] === 'Receiving objects' ? Math.round(pct * 0.9) : 90 + Math.round(pct * 0.1)
}

export async function cloneRepository(opts: CloneOptions): Promise<CloneResult> {
  const run = opts.run ?? runGit
  const name = safeRepoDirName(opts.name)
  if (!name) return { ok: false, reason: 'invalid-name' }
  await mkdir(opts.root, { recursive: true })
  const target = await resolveCloneTarget(opts.root, name, opts.url, run)
  if (!target) return { ok: false, reason: 'no-room' }
  if (target.kind === 'existing') return { ok: true, path: target.path, existed: true }
  if (opts.signal?.aborted) return { ok: false, reason: 'canceled' }
  const ok = await withGitCredential(opts.root, opts.url, opts.token, run, (env) =>
    spawnClone(opts.root, opts.url, target.path, env, opts.signal, opts.onProgress))
  if (ok === true) return { ok: true, path: target.path, existed: false }
  // Pasta incompleta é nossa (não existia antes): pode apagar.
  await rm(target.path, { recursive: true, force: true }).catch(() => undefined)
  return { ok: false, reason: ok === 'canceled' ? 'canceled' : 'failed' }
}

function spawnClone(
  cwd: string, url: string, dest: string, env: NodeJS.ProcessEnv,
  signal: AbortSignal | undefined, onProgress: ((p: CloneProgress) => void) | undefined
): Promise<true | 'canceled' | 'failed'> {
  return new Promise((resolve) => {
    // `--` separa o destino de qualquer opção; o token só vive no `env`.
    // Grupo próprio (POSIX): cancelar encerra também os ajudantes do git.
    let child: ChildProcess
    try {
      child = spawn(gitBinary(), ['clone', '--progress', '--no-recurse-submodules', '--', url, dest], {
        cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32',
        env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0' }
      })
    } catch {
      // O Windows recusa na hora um "git" que não é executável (EFTYPE/EINVAL).
      resolve('failed')
      return
    }
    let last = -1
    let canceled = false
    const abort = (): void => { canceled = true; killTree(child) }
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
    child.stderr?.on('data', (buf: Buffer) => {
      // Só a porcentagem sai daqui; a saída do git nunca vai para log.
      for (const piece of buf.toString().split(/[\r\n]+/)) {
        const pct = progressFromGit(piece)
        if (pct !== null && pct !== last) { last = pct; onProgress?.({ percent: pct }) }
      }
    })
    const done = (result: true | 'canceled' | 'failed'): void => {
      signal?.removeEventListener('abort', abort)
      resolve(result)
    }
    child.on('error', () => done(canceled ? 'canceled' : 'failed'))
    // `exit`, não `close`: um ajudante órfão pode segurar o stderr aberto.
    child.on('exit', (code) => done(canceled ? 'canceled' : code === 0 ? true : 'failed'))
  })
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined)
    } else {
      process.kill(-child.pid, 'SIGTERM')
    }
  } catch {
    try { child.kill() } catch { /* já saiu */ }
  }
}
