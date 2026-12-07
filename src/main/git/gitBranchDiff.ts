import type { GitDiffHunk, GitFileDiff, GitFileStatus, GitOtherFile } from '../../shared/gitBranches'
import { runGit, type GitRunner } from '../po/poGit'
import { readRepo } from './gitState'

/** O que uma branch do origin mudou, arquivo por arquivo (só leitura). */
const MAX_LINES = 1500
const MAX_LINE_CHARS = 500
const MAX_BYTES = 4 * 1024 * 1024
const STATUS: Record<string, GitFileStatus> = { A: 'new', C: 'new', D: 'removed', R: 'renamed' }

/** `-z` separa por NUL: nome com espaço ou acento chega inteiro. */
export async function changedFiles(root: string, ref: string, run: GitRunner): Promise<GitOtherFile[]> {
  const [names, stats] = await Promise.all(
    ['--name-status', '--numstat'].map((mode) => run(root, ['diff', mode, '-z', '-M', `HEAD...${ref}`, '--']))
  )
  const counts = new Map<string, { added: number; removed: number; binary: boolean }>()
  const stat = stats.split('\0')
  for (let i = 0; i < stat.length; i++) {
    const [added, removed, path] = stat[i].split('\t')
    if (path === undefined) continue
    // Renomeado: o caminho vem vazio e os dois nomes vêm nos campos seguintes.
    const target = path || stat[(i += 2)]
    counts.set(target, { added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' })
  }
  const files: GitOtherFile[] = []
  const name = names.split('\0')
  for (let i = 0; i < name.length - 1; ) {
    const code = name[i++][0]
    const from = code === 'R' || code === 'C' ? name[i++] : undefined
    const path = name[i++]
    files.push({
      path,
      ...(code === 'R' ? { from } : {}),
      status: STATUS[code] ?? 'changed',
      ...(counts.get(path) ?? { added: 0, removed: 0, binary: false })
    })
  }
  return files
}

export function parseDiff(text: string): Omit<GitFileDiff, 'ok'> {
  const hunks: GitDiffHunk[] = []
  let before = 0
  let after = 0
  let total = 0
  for (const line of text.split('\n')) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (head) {
      before = Number(head[1])
      after = Number(head[2])
      hunks.push({ head: line.slice(0, MAX_LINE_CHARS), lines: [] })
      continue
    }
    const hunk = hunks[hunks.length - 1]
    const mark = line[0]
    if (!hunk || (mark !== '+' && mark !== '-' && mark !== ' ')) continue
    if (total++ >= MAX_LINES) return { hunks, truncated: true }
    hunk.lines.push({
      kind: mark === '+' ? 'add' : mark === '-' ? 'del' : 'same',
      before: mark === '+' ? null : before++,
      after: mark === '-' ? null : after++,
      text: line.slice(1, MAX_LINE_CHARS + 1).replace(/\r$/, '')
    })
  }
  return { hunks, truncated: false }
}

export async function readFileDiff(cwd: string, name: string, path: string, from?: string, run: GitRunner = runGit): Promise<GitFileDiff> {
  const failed: GitFileDiff = { ok: false, hunks: [], truncated: false }
  try {
    const snap = await readRepo(cwd, run)
    if (!('state' in snap)) return failed
    const { root } = snap.state
    const ref = `refs/remotes/origin/${name}`
    await run(root, ['show-ref', '--verify', '--quiet', ref])
    // --literal-pathspecs: o caminho é um nome de arquivo, nunca um padrão.
    const text = await run(
      root,
      ['--literal-pathspecs', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', `HEAD...${ref}`, '--', ...(from ? [from, path] : [path])],
      { maxBuffer: MAX_BYTES }
    )
    return { ok: true, ...parseDiff(text) }
  } catch (error) {
    // Diff maior que o teto: avisa que é grande em vez de dizer que falhou.
    const tooBig = (error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    return tooBig ? { ok: true, hunks: [], truncated: true } : failed
  }
}
