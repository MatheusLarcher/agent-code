/** O estado dos PRs das tarefas: consulta ao abrir e a cada 5 min, só enquanto houver PR aberto ou aprovado. */
import { useEffect, useRef } from 'react'
import type { TarefaWorktree } from '@shared/tarefaWorktree'
import type { WorktreeApi } from '@shared/worktreeIpc'
import type { Conversation } from '../types'

type EstadoPr = NonNullable<TarefaWorktree['pr']>['estado']
export const PR_CONSULTA_MS = 5 * 60_000

export function prsParaConsultar(convs: readonly Conversation[]): { projeto: string; numero: number; slug: string; ids: string[] }[] {
  const porTarefa = new Map<string, { projeto: string; numero: number; slug: string; ids: string[] }>()
  for (const c of convs) {
    const pr = c.tarefa?.pr
    if (!pr || (pr.estado !== 'aberto' && pr.estado !== 'aprovado')) continue
    const chave = `${c.cwd}\u0000${c.tarefa!.slug}`
    const g = porTarefa.get(chave)
    if (g) g.ids.push(c.id)
    else porTarefa.set(chave, { projeto: c.cwd, numero: pr.numero, slug: c.tarefa!.slug, ids: [c.id] })
  }
  return [...porTarefa.values()]
}

export async function atualizarEstadosDosPrs(
  convs: readonly Conversation[],
  api: Pick<WorktreeApi, 'worktreeEstadoPr'>,
  atualizar: (ids: string[], estado: EstadoPr) => void
): Promise<void> {
  for (const p of prsParaConsultar(convs)) {
    const r = await api.worktreeEstadoPr({ projeto: p.projeto, numero: p.numero }).catch(() => null)
    const atual = convs.find((c) => c.id === p.ids[0])?.tarefa?.pr?.estado
    if (r?.ok && r.valor !== atual) atualizar(p.ids, r.valor)
  }
}

export function useEstadoDosPrs(
  convs: readonly Conversation[],
  api: Pick<WorktreeApi, 'worktreeEstadoPr'>,
  atualizar: (ids: string[], estado: EstadoPr) => void
): void {
  const ref = useRef({ convs, atualizar })
  ref.current = { convs, atualizar }
  const temPr = prsParaConsultar(convs).length > 0
  useEffect(() => {
    if (!temPr) return
    const rodar = (): void => void atualizarEstadosDosPrs(ref.current.convs, api, ref.current.atualizar)
    rodar()
    const id = setInterval(rodar, PR_CONSULTA_MS)
    return () => clearInterval(id)
  }, [temPr, api])
}
