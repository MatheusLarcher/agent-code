import { open } from 'node:fs/promises'
import { join } from 'node:path'
import type { GitSaveFile } from '../../shared/git'
import type { GitRunner } from '../po/poGit'

/**
 * As edições de cada arquivo na janela de salvar: linhas a mais e a menos,
 * como no GitHub. Rastreado sai do `git diff --numstat` contra o HEAD; novo
 * (fora do git) conta as linhas do arquivo. Falhar aqui nunca impede salvar:
 * o arquivo só fica sem números.
 */

const MAX_READ = 2 * 1024 * 1024

type Counts = { added: number; removed: number; binary: boolean }

/** `-z`: nome com espaço ou acento chega inteiro; renomeado vem com os dois nomes depois. */
export function parseNumstat(text: string): Map<string, Counts> {
  const out = new Map<string, Counts>()
  const parts = text.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const [added, removed, path] = parts[i].split('\t')
    if (path === undefined) continue
    const target = path || parts[(i += 2)]
    if (target) out.set(target, { added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' })
  }
  return out
}

async function countNewFile(abs: string): Promise<Counts | null> {
  const fh = await open(abs, 'r').catch(() => null)
  if (!fh) return null
  try {
    const buf = Buffer.alloc(MAX_READ)
    const { bytesRead } = await fh.read(buf, 0, MAX_READ, 0)
    const data = buf.subarray(0, bytesRead)
    if (data.includes(0)) return { added: 0, removed: 0, binary: true }
    if (bytesRead === MAX_READ) return null
    let lines = 0
    for (const b of data) if (b === 10) lines++
    if (bytesRead > 0 && data[bytesRead - 1] !== 10) lines++
    return { added: lines, removed: 0, binary: false }
  } finally {
    await fh.close()
  }
}

export async function withLineCounts(root: string, files: GitSaveFile[], hasCommits: boolean, run: GitRunner): Promise<GitSaveFile[]> {
  const stats = hasCommits
    ? await run(root, ['diff', '--numstat', '-z', '-M', 'HEAD', '--']).then(parseNumstat, () => new Map<string, Counts>())
    : new Map<string, Counts>()
  return Promise.all(
    files.map(async (f) => {
      if (f.kind === 'deleted' && !stats.has(f.path)) return f
      const counts = stats.get(f.path) ?? (f.kind === 'untracked' || f.kind === 'added' ? await countNewFile(join(root, f.path)).catch(() => null) : null)
      return counts ? { ...f, ...counts } : f
    })
  )
}
