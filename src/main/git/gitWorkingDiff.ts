import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import type { GitFileDiff } from '../../shared/gitBranches'
import { runGit, type GitRunner } from '../po/poGit'
import { parseDiff } from './gitBranchDiff'
import { readRepo } from './gitState'

/**
 * As edições de um arquivo AINDA NÃO SALVO (janela de salvar): o mesmo formato
 * do código das outras branches. Rastreado: `git diff HEAD`. Novo (fora do git)
 * ou repositório sem commit: o arquivo inteiro como linhas a mais.
 */

const MAX_BYTES = 4 * 1024 * 1024
const MAX_LINES = 1500

function wholeFileAsAdded(text: string): GitFileDiff {
  const lines = text.replace(/\r?\n$/, '').split(/\r?\n/)
  const shown = lines.slice(0, MAX_LINES)
  return {
    ok: true,
    truncated: lines.length > MAX_LINES,
    hunks: [{ head: `@@ -0,0 +1,${lines.length} @@`, lines: shown.map((t, i) => ({ kind: 'add', before: null, after: i + 1, text: t.slice(0, 500) })) }]
  }
}

export async function readWorkingDiff(cwd: string, path: string, run: GitRunner = runGit): Promise<GitFileDiff> {
  const failed: GitFileDiff = { ok: false, hunks: [], truncated: false }
  try {
    const snap = await readRepo(cwd, run)
    if (!('state' in snap)) return failed
    const { root, hasCommits } = snap.state
    // O caminho vem da tela: só arquivo de dentro do projeto.
    const abs = join(root, path)
    const rel = relative(root, abs)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return failed
    const tracked = hasCommits && (await run(root, ['--literal-pathspecs', 'ls-files', '--error-unmatch', '--', path]).then(() => true, () => false))
    if (tracked) {
      const text = await run(root, ['--literal-pathspecs', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', 'HEAD', '--', path], { maxBuffer: MAX_BYTES })
      return { ok: true, ...parseDiff(text) }
    }
    const buf = await readFile(abs)
    if (buf.length > MAX_BYTES) return { ok: true, hunks: [], truncated: true }
    if (buf.includes(0)) return failed
    return wholeFileAsAdded(buf.toString('utf8'))
  } catch (error) {
    const tooBig = (error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    return tooBig ? { ok: true, hunks: [], truncated: true } : failed
  }
}
