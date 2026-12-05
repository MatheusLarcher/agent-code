import { normalize } from 'node:path'
import type { GitChangedFile, GitFileKind, GitRepoState, GitState } from '../../shared/git'
import { runGit, type GitRunner } from '../po/poGit'
import { isMissingGitError } from './gitBinary'

/**
 * O estado de uma pasta no git, para os sinais ●N ↑N ↓N e a janela de salvar.
 *
 * Uma leitura: `git status --porcelain=v2 --branch -z -uall`. O `-z` entrega
 * os caminhos crus (sem aspas nem escapes) e o `# branch.ab +N -M` traz o
 * quanto está à frente/atrás pela ÚLTIMA referência conhecida — sem rede.
 *
 * Nunca lança: git ausente, pasta que não é repositório e falha viram estados.
 */

/** O `status` lê a árvore inteira: em repositório grande, 5 s não bastam. */
const STATUS_TIMEOUT_MS = 20_000

export interface ParsedStatus {
  oid: string | null
  head: string | null
  upstream: string | null
  ahead: number
  behind: number
  files: GitChangedFile[]
}

function kindOf(xy: string): GitFileKind {
  if (xy.includes('D')) return 'deleted'
  if (xy.includes('A')) return 'added'
  if (xy.includes('R') || xy.includes('C')) return 'renamed'
  return 'modified'
}

/** O resto do registro depois de `n` campos separados por espaço (o caminho pode ter espaços). */
function afterFields(record: string, n: number): string {
  let index = 0
  for (let i = 0; i < n; i++) {
    index = record.indexOf(' ', index)
    if (index < 0) return ''
    index += 1
  }
  return record.slice(index)
}

export function parseStatusV2(text: string): ParsedStatus {
  const out: ParsedStatus = { oid: null, head: null, upstream: null, ahead: 0, behind: 0, files: [] }
  const records = text.split('\0')
  for (let i = 0; i < records.length; i++) {
    const record = records[i]
    if (!record) continue
    if (record.startsWith('# ')) {
      const [key, ...rest] = record.slice(2).split(' ')
      const value = rest.join(' ')
      if (key === 'branch.oid') out.oid = value === '(initial)' ? null : value
      else if (key === 'branch.head') out.head = value === '(detached)' ? null : value
      else if (key === 'branch.upstream') out.upstream = value || null
      else if (key === 'branch.ab') {
        const match = value.match(/^\+(\d+) -(\d+)$/)
        if (match) {
          out.ahead = Number(match[1])
          out.behind = Number(match[2])
        }
      }
      continue
    }
    const type = record[0]
    if (type === '1') out.files.push({ path: afterFields(record, 8), kind: kindOf(record.slice(2, 4)) })
    else if (type === '2') {
      // O caminho antigo vem no registro seguinte.
      out.files.push({ path: afterFields(record, 9), kind: 'renamed', from: records[i + 1] || undefined })
      i += 1
    } else if (type === 'u') out.files.push({ path: afterFields(record, 10), kind: 'conflict' })
    else if (type === '?') out.files.push({ path: record.slice(2), kind: 'untracked' })
  }
  out.files = out.files.filter((f) => f.path)
  return out
}

export interface RepoSnapshot {
  state: GitRepoState
  files: GitChangedFile[]
}

/** O estado + a lista de arquivos (a janela de salvar usa os dois). */
export async function readRepo(cwd: string, run: GitRunner = runGit): Promise<RepoSnapshot | Exclude<GitState, GitRepoState>> {
  if (!cwd) return { kind: 'not-repo' }
  let root: string
  try {
    const out = (await run(cwd, ['rev-parse', '--is-inside-work-tree', '--show-toplevel'])).split(/\r?\n/)
    if (out[0]?.trim() !== 'true' || !out[1]?.trim()) return { kind: 'not-repo' }
    // No Windows o git devolve `C:/x/y`; o resto do app usa o separador do sistema.
    root = normalize(out[1].trim())
  } catch (error) {
    return isMissingGitError(error) ? { kind: 'missing-git' } : { kind: 'not-repo' }
  }
  try {
    const [status, remotes] = await Promise.all([
      run(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], {
        timeoutMs: STATUS_TIMEOUT_MS,
        maxBuffer: 32 * 1024 * 1024
      }),
      run(root, ['remote']).catch(() => '')
    ])
    const parsed = parseStatusV2(status)
    const state: GitRepoState = {
      kind: 'repo',
      root,
      branch: parsed.head,
      detached: parsed.head === null,
      hasCommits: parsed.oid !== null,
      hasOrigin: remotes.split(/\r?\n/).some((name) => name.trim() === 'origin'),
      upstream: parsed.upstream,
      ahead: parsed.upstream ? parsed.ahead : 0,
      behind: parsed.upstream ? parsed.behind : 0,
      changed: parsed.files.length
    }
    return { state, files: parsed.files }
  } catch (error) {
    if (isMissingGitError(error)) return { kind: 'missing-git' }
    const message = error instanceof Error ? error.message : String(error)
    return { kind: 'error', message: message.split(/\r?\n/)[0].slice(0, 300) }
  }
}

export async function readGitState(cwd: string, run: GitRunner = runGit): Promise<GitState> {
  const snap = await readRepo(cwd, run)
  return 'state' in snap ? snap.state : snap
}
