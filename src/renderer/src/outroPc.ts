/**
 * Conversas de projetos que só têm pasta em outro PC (cwd vazio neste): a barra lateral as mostra
 * separadas por projeto, pela pasta de lá (remotePath, lido do banco).
 */
import type { Conversation } from './types'
import type { SidebarProject } from './components/Sidebar'

/** Último nome do caminho, com barra de Windows ou de Mac (a pasta pode ser do outro PC). */
export function pastaDe(caminho: string): string {
  return caminho.split(/[\\/]/).filter(Boolean).pop() ?? caminho
}

/** As conversas sem pasta neste PC, um projeto por pasta do outro PC (as do sandbox de lá juntas). */
export function projetosDeOutroPc(remotos: ReadonlyMap<string, Conversation[]>): SidebarProject[] {
  const grupos = new Map<string, { nome: string; remoto: string; cs: Conversation[] }>()
  for (const [remoto, cs] of remotos) {
    const sandbox = /[\\/]sandbox[\\/]/i.test(remoto)
    const chave = sandbox ? 'sandbox' : remoto.toLowerCase()
    const g = grupos.get(chave) ?? { nome: sandbox ? 'Sandbox' : remoto ? pastaDe(remoto) : 'Sem pasta', remoto, cs: [] }
    g.cs.push(...cs)
    grupos.set(chave, g)
  }
  return [...grupos.values()]
    .map(({ nome, remoto, cs }) => {
      const conversations = [...cs].sort((a, b) => b.updatedAt - a.updatedAt)
      return { path: `outro-pc:${remoto}`, name: nome, remoto: remoto || nome, icon: null, conversations, total: conversations.length }
    })
    .sort((a, b) => b.conversations[0].updatedAt - a.conversations[0].updatedAt)
}
