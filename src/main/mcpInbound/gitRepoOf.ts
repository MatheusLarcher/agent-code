/**
 * Raiz git de uma pasta, para o agent_code_projetos separar o que está dentro e
 * fora de repositório. Sobe pelas pastas-mãe procurando `.git` (pasta, ou
 * arquivo num worktree/submódulo). Só lê o disco; nada de rodar o git.
 */
import { stat } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'

/** Quantas pastas-mãe subir no máximo (evita varrer o disco inteiro). */
const MAX_NIVEIS = 12

export type ExisteFn = (p: string) => Promise<boolean>

const existe: ExisteFn = async (p) => (await stat(p).catch(() => null)) !== null

/** Nome da pasta raiz do repositório que contém `cwd`, ou null fora do git. */
export async function gitRepoOf(cwd: string, existeFn: ExisteFn = existe): Promise<string | null> {
  if (!cwd.trim()) return null
  let atual = resolve(cwd)
  for (let i = 0; i < MAX_NIVEIS; i++) {
    if (await existeFn(`${atual}/.git`)) return basename(atual) || atual
    const mae = dirname(atual)
    if (mae === atual) return null
    atual = mae
  }
  return null
}
