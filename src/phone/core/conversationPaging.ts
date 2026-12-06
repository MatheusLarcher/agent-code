import { CONVERSATION_IDS_MAX } from '@shared/remotePagination'
import type { ConvSummary, StateResponse } from './types'

export function mergeConversations(prev: ConvSummary[], data: StateResponse): ConvSummary[] {
  if (!data.conversationPage) return data.conversations ?? [] // PC antigo
  const removed = new Set(data.conversationPage.removed ?? [])
  const byId = new Map(prev.filter((c) => !removed.has(c.id)).map((c) => [c.id, c]))
  for (const c of data.conversations ?? []) {
    const old = byId.get(c.id)
    // O feed da Central vem da rota própria; resumos não o apagam.
    byId.set(c.id, old?.central && !c.central ? { ...c, central: old.central } : c)
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
}

export function idsQuery(ids: string[]): string {
  return `ids=${encodeURIComponent(JSON.stringify(ids))}`
}

/** Atualiza só os resumos já recebidos, em pedidos limitados. Não amplia o catálogo. */
export async function refreshKnown(
  ids: string[], request: <T>(path: string) => Promise<T>
): Promise<StateResponse[]> {
  const out: StateResponse[] = []
  for (let i = 0; i < ids.length; i += CONVERSATION_IDS_MAX) {
    out.push(await request<StateResponse>(`/api/conversations?onlyIds=1&${idsQuery(ids.slice(i, i + CONVERSATION_IDS_MAX))}`))
  }
  return out
}
