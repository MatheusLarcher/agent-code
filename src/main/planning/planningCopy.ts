import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { planDirPath } from './planningRoot'

const existe = (p: string): Promise<boolean> => fs.lstat(p).then(() => true, () => false)

/**
 * "Trocar pasta do projeto": a pasta dos planos sai do nome da pasta do projeto, então os planos
 * das conversas movidas são copiados para a do projeto novo. O original fica; plano que já existe
 * no destino nunca é sobrescrito e volta em `jaExistiam`.
 */
export async function copyPlans(from: string, to: string, slugs: readonly string[]): Promise<{ jaExistiam: string[] }> {
  const jaExistiam: string[] = []
  for (const slug of new Set(slugs)) {
    const origem = planDirPath(from, slug)
    const destino = planDirPath(to, slug)
    // Mesmo nome de pasta = mesma raiz de planos: nada a copiar.
    if (origem === destino || !(await existe(origem))) continue
    if (await existe(destino)) {
      jaExistiam.push(slug)
      continue
    }
    const tmp = path.join(path.dirname(destino), `.${slug}.${randomUUID()}.tmp`)
    try {
      await fs.cp(origem, tmp, { recursive: true, filter: async (p) => !(await fs.lstat(p)).isSymbolicLink() })
      await fs.rename(tmp, destino)
    } finally {
      await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined)
    }
  }
  return { jaExistiam }
}
