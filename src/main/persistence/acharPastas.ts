/**
 * Acha neste PC a pasta de projetos que só têm pasta em outro PC (conversas que vieram pelo banco).
 * A identidade do projeto sai do git (endereço + primeiro commit; projectIdentity.ts), então o
 * clone do mesmo repositório aqui tem o mesmo projectId que lá. Repositório renomeado muda o
 * endereço: quando o pedido traz o endereço antigo, refaz a conta com ele e o primeiro commit do
 * clone daqui — o primeiro commit não muda com o nome. Primeiro confere a pasta que a outra
 * instalação gravou (a Homol e o Agent Code no MESMO PC são duas instalações: a pasta de lá é a
 * daqui); depois olha as subpastas diretas das pastas de projetos de costume, sem descer mais.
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
  /** A pasta que outra instalação gravou para o projeto; no mesmo PC, é a daqui. */
  pastaGravada?: string
}

type LerGit = (pasta: string) => Promise<{ localPath: string; remoteGit: string; rootCommit: string }>

/** projectId → pasta deste PC, só dos ids pedidos que foram achados. */
export async function acharPastasDosProjetos(
  pedidos: readonly (string | ProjetoProcurado)[],
  raizes: readonly string[] = RAIZES_DE_PROJETOS.map((r) => join(homedir(), r)),
  lerGit: LerGit = readGitFacts
): Promise<Record<string, string>> {
  const faltam = new Map<string, string>()
  const gravadas: Array<{ id: string; pasta: string }> = []
  for (const p of pedidos) {
    const { id, remoteGit = '', pastaGravada } = typeof p === 'string' ? { id: p } : p
    faltam.set(id, remoteGit)
    if (pastaGravada) gravadas.push({ id, pasta: pastaGravada })
  }
  const achadas: Record<string, string> = {}
  // Sem primeiro commit não há o que confirmar: só a identidade daqui vale.
  const casa = (id: string, remotoAntigo: string, git: { localPath: string; remoteGit: string; rootCommit: string }): boolean =>
    id === identityFromGit(git.remoteGit, git.rootCommit, git.localPath).projectId ||
    (!!git.rootCommit && !!remotoAntigo && remotoAntigo !== git.remoteGit &&
      identityFromGit(remotoAntigo, git.rootCommit, git.localPath).projectId === id)
  for (const { id, pasta } of gravadas) {
    const git = await lerGit(pasta).catch(() => null)
    if (!git || !casa(id, faltam.get(id) ?? '', git)) continue
    achadas[id] = pasta
    faltam.delete(id)
  }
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
      for (const [id, remotoAntigo] of faltam) {
        if (!casa(id, remotoAntigo, git)) continue
        achadas[id] = pasta
        faltam.delete(id)
        break
      }
    }
  }
  return achadas
}
