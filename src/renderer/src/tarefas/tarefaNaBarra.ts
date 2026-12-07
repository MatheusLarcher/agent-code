/**
 * A linha da tarefa na barra lateral (etapa 2): "em revisão" quando a lista de passos da conversa mais recente
 * da tarefa está toda concluída, e negrito quando algo mudou depois da última vez que você abriu a tarefa
 * (modelo do Orca). O "visto" fica só neste PC (localStorage).
 */
import type { TarefaWorktree } from '@shared/tarefaWorktree'
import type { Conversation } from '../types'

const CHAVE = 'agentcode.tarefas.vistas'
const chave = (projeto: string, t: TarefaWorktree): string => `${projeto}\u0000${t.slug}`
const ultimaMudanca = (convs: readonly Conversation[]): number => Math.max(0, ...convs.map((c) => c.updatedAt ?? 0))

function ler(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

export function passosConcluidos(convs: readonly Conversation[]): boolean {
  const recente = [...convs].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]
  const itens = recente?.todoPlan?.items ?? []
  return itens.length > 0 && itens.every((i) => i.status === 'completed')
}

export function tarefaNaoLida(projeto: string, t: TarefaWorktree, convs: readonly Conversation[], ativaId: string | null): boolean {
  if (convs.some((c) => c.id === ativaId)) return false
  const visto = ler()[chave(projeto, t)]
  // Primeira vez que a barra vê a tarefa: o que existe agora conta como visto.
  if (visto === undefined) {
    marcarTarefaVista(projeto, t, convs)
    return false
  }
  return ultimaMudanca(convs) > visto
}

export function marcarTarefaVista(projeto: string, t: TarefaWorktree, convs: readonly Conversation[]): void {
  try {
    const v = ler()
    v[chave(projeto, t)] = ultimaMudanca(convs)
    localStorage.setItem(CHAVE, JSON.stringify(v))
  } catch {
    // sem armazenamento, o negrito só dura até fechar o app
  }
}
