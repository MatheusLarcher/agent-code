/**
 * Acha neste PC a pasta de projetos que só têm pasta em outro PC (conversas que vieram pelo banco).
 * A identidade do projeto sai do git (endereço + primeiro commit; projectIdentity.ts), então o
 * clone do mesmo repositório aqui tem o mesmo projectId que lá. Repositório renomeado muda o
 * endereço: quando o pedido traz o endereço antigo, refaz a conta com ele e o primeiro commit do
 * clone daqui — o primeiro commit não muda com o nome. Olha as subpastas diretas das pastas de
 * projetos de costume; não desce mais fundo.
 */
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { identityFromGit, readGitFacts } from './projectIdentity'

/** Onde as pastas de projetos costumam ficar (relativo à pasta do usuário). */
export const RAIZES_DE_PROJETOS = ['projetos', 'Projetos', 'projects', 'Projects', 'code', 'dev', join('Documents', 'GitHub')]

export interface ProjetoProcurado {
  id: string
  /** Endereço do git gravado com o projeto (o de antes, se o repositório foi renomeado). */
  remoteGit?: string
}

type LerGit = (pasta: string) => Promise<{ localPath: string; remoteGit: string; rootCommit: string }>

/** projectId → pasta deste PC, só dos ids pedidos que foram achados. */
export async function acharPastasDosProjetos(
  pedidos: readonly (string | ProjetoProcurado)[],
  raizes: readonly string[] = RAIZES_DE_PROJETOS.map((r) => join(homedir(), r)),
  lerGit: LerGit = readGitFacts
): Promise<Record<string, string>> {
  const faltam = new Map<string, string>()
  for (const p of pedidos) {
    const { id, remoteGit = '' } = typeof p === 'string' ? { id: p } : p
    faltam.set(id, remoteGit)
  }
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
      const git = await lerGit(pasta).catch(() => null)
      if (!git) continue
      const daqui = identityFromGit(git.remoteGit, git.rootCommit, git.localPath).projectId
      for (const [id, remotoAntigo] of faltam) {
        // Sem primeiro commit não há o que confirmar: só a identidade daqui vale.
        const casou = id === daqui || (!!git.rootCommit && !!remotoAntigo && remotoAntigo !== git.remoteGit &&
          identityFromGit(remotoAntigo, git.rootCommit, git.localPath).projectId === id)
        if (!casou) continue
        achadas[id] = pasta
        faltam.delete(id)
        break
      }
    }
  }
  return achadas
}
