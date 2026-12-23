import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { FolderContents } from '@shared/ipc'

/** Arquivos que o sistema cria sozinho: uma pasta só com eles continua vazia para o usuário. */
const DO_SISTEMA = new Set(['.directory', '.DS_Store', 'desktop.ini', 'Thumbs.db'])
const MAX_NOMES = 8

const temGit = (dir: string): Promise<boolean> => stat(join(dir, '.git')).then(() => true, () => false)

/** O que há numa pasta que o usuário acabou de apontar como projeto. Lança se não der para ler. */
export async function folderContents(dir: string): Promise<FolderContents> {
  const itens = (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !DO_SISTEMA.has(e.name))
    .sort((a, b) => a.name.localeCompare(b.name))
  // Repositório com submódulos é um projeto só, não uma pasta de projetos.
  const projetos = itens.some((e) => e.name === '.git')
    ? []
    : (await Promise.all(itens.map(async (e) => ((await temGit(join(dir, e.name))) ? e.name : '')))).filter(Boolean)
  return {
    total: itens.length,
    nomes: itens.slice(0, MAX_NOMES).map((e) => e.name),
    projetos: projetos.slice(0, MAX_NOMES),
    totalProjetos: projetos.length
  }
}
