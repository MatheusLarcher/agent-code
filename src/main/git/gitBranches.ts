import type { GitBranchesResult, GitBringResult, GitOtherBranch } from '../../shared/gitBranches'
import { runGit, type GitRunner } from '../po/poGit'
import { readRepo } from './gitState'

/**
 * Lê só referências já baixadas (a fila de busca do app cuida da rede).
 * Nada aqui muda arquivos, a não ser `bringBranch`.
 */
const MAX_BRANCHES = 30
const MAX_COMMITS = 5
const MAX_FILES = 50
const lines = (text: string): string[] => text.split(/\r?\n/).filter(Boolean)
const empty: GitBranchesResult = { current: null, branches: [], quiet: [] }

/** Testa a junção sem tocar na árvore (git 2.38+). Sai com 1 quando há conflito. */
async function conflictsWith(root: string, ref: string, run: GitRunner): Promise<string[] | null> {
  try {
    await run(root, ['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', ref])
    return []
  } catch (error) {
    const { code, stdout } = error as { code?: unknown; stdout?: unknown }
    return code === 1 && typeof stdout === 'string' ? lines(stdout).slice(1, MAX_FILES + 1) : null
  }
}

async function readBranch(root: string, name: string, run: GitRunner): Promise<GitOtherBranch | null> {
  const ref = `refs/remotes/origin/${name}`
  // --cherry-pick: commit já copiado para cá não conta como novidade.
  const log = lines(await run(root, ['log', '--no-merges', '--cherry-pick', '--right-only', '--format=%H%x1f%an%x1f%cI%x1f%s', `HEAD...${ref}`, '--']))
  if (!log.length) return null
  const [tip, behind, stat, conflicts] = await Promise.all([
    run(root, ['rev-parse', ref]),
    run(root, ['rev-list', '--count', `${ref}..HEAD`]),
    run(root, ['-c', 'core.quotepath=off', 'diff', '--numstat', '--no-renames', `HEAD...${ref}`, '--']),
    conflictsWith(root, ref, run)
  ])
  const changes = lines(stat).map((line) => line.split('\t'))
  return {
    name,
    tip: tip.trim(),
    count: log.length,
    commits: log.slice(0, MAX_COMMITS).map((line) => {
      const [hash, author, when, subject] = line.split('\x1f')
      return { hash: hash.slice(0, 8), author, when, subject: subject ?? '' }
    }),
    behind: Number(behind.trim()) || 0,
    files: changes.slice(0, MAX_FILES).map((c) => c[2]),
    added: changes.reduce((sum, c) => sum + (Number(c[0]) || 0), 0),
    removed: changes.reduce((sum, c) => sum + (Number(c[1]) || 0), 0),
    conflicts
  }
}

export async function listOtherBranches(cwd: string, run: GitRunner = runGit): Promise<GitBranchesResult> {
  try {
    const snap = await readRepo(cwd, run)
    if (!('state' in snap) || !snap.state.hasCommits) return empty
    const { root, branch, upstream } = snap.state
    // A própria branch já aparece no ↓N; não repete aqui.
    const own = new Set([branch, upstream?.replace(/^origin\//, ''), 'HEAD'])
    const names = lines(await run(root, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)', 'refs/remotes/origin']))
      .map((ref) => ref.replace('refs/remotes/origin/', ''))
      .filter((name) => !own.has(name))
      .slice(0, MAX_BRANCHES)
    const result: GitBranchesResult = { current: branch, branches: [], quiet: [] }
    for (const name of names) {
      const found = await readBranch(root, name, run).catch(() => null)
      if (found) result.branches.push(found)
      else result.quiet.push(name)
    }
    return result
  } catch {
    return empty
  }
}

/** Junta a branch na atual, só neste PC. Falhou = volta ao que era. */
export async function bringBranch(cwd: string, name: string, busy: (root: string) => Promise<boolean>, run: GitRunner = runGit): Promise<GitBringResult> {
  const snap = await readRepo(cwd, run)
  if (!('state' in snap) || !snap.state.branch) return { ok: false, code: 'failed' }
  const { root } = snap.state
  if (await busy(root)) return { ok: false, code: 'busy' }
  const listed = await listOtherBranches(root, run)
  const branch = listed.branches.find((b) => b.name === name)
  if (!branch) return { ok: false, code: 'gone' }
  if (branch.conflicts?.length) return { ok: false, code: 'conflict' }
  const merging = (): Promise<boolean> => run(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).then(() => true, () => false)
  // Junção que já estava pela metade é do usuário: não encosta.
  if (await merging()) return { ok: false, code: 'local-changes' }
  if (await busy(root)) return { ok: false, code: 'busy' }
  try {
    await run(root, ['merge', '--no-edit', `refs/remotes/origin/${name}`], { write: true, timeoutMs: 120_000 })
    return { ok: true }
  } catch (error) {
    if (await merging()) await run(root, ['merge', '--abort'], { write: true }).catch(() => undefined)
    const output = `${(error as { stderr?: string }).stderr ?? ''}`
    return { ok: false, code: /would be overwritten|local changes|not committed/i.test(output) ? 'local-changes' : 'failed' }
  }
}
