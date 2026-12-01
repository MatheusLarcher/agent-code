/**
 * Acha neste PC a pasta de projetos que só têm pasta em outro PC (conversas que vieram pelo banco).
 * A identidade do projeto sai do git (endereço + primeiro commit; projectIdentity.ts), então o
 * clone do mesmo repositório aqui tem o mesmo projectId que lá. Olha as subpastas diretas das
 * pastas de projetos de costume; não desce mais fundo.
 */
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolveProjectIdentity } from './projectIdentity'

/** Onde as pastas de projetos costumam ficar (relativo à pasta do usuário). */
export const RAIZES_DE_PROJETOS = ['projetos', 'Projetos', 'projects', 'Projects', 'code', 'dev', join('Documents', 'GitHub')]

/** projectId → pasta deste PC, só dos ids pedidos que foram achados. */
export async function acharPastasDosProjetos(
  ids: readonly string[],
  raizes: readonly string[] = RAIZES_DE_PROJETOS.map((r) => join(homedir(), r)),
  identidade: (pasta: string) => Promise<{ projectId: string }> = resolveProjectIdentity
): Promise<Record<string, string>> {
  const faltam = new Set(ids)
  const achadas: Record<string, string> = {}
  const vistas = new Set<string>()
  for (const raiz of raizes) {
    if (!faltam.size) break
    const itens = await readdir(raiz, { withFileTypes: true }).catch(() => [])
    for (const item of itens) {
      if (!faltam.size) break
      if (!item.isDirectory() || item.name.startsWith('.')) continue
      const pasta = join(raiz, item.name)
      // Em disco que não diferencia maiúsculas, "projetos" e "Projetos" são a mesma pasta.
      const chave = pasta.toLowerCase()
      if (vistas.has(chave)) continue
      vistas.add(chave)
      const id = await identidade(pasta).then((x) => x.projectId, () => null)
      if (id && faltam.has(id)) {
        achadas[id] = pasta
        faltam.delete(id)
      }
    }
  }
  return achadas
}
