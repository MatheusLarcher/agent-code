import { randomUUID } from 'node:crypto'
import { CONVERSATION_IDS_MAX, pageLimit } from '../../shared/remotePagination'
import type { RemoteConversationLight } from '../../shared/ipc'
import type { RemoteConversationStore } from './remoteConversations'

const compare = (a: { updatedAt: number; id: string }, b: { updatedAt: number; id: string }): number =>
  b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

interface Snapshot { ids: string[] }
const snapshots = new WeakMap<RemoteConversationStore, Map<string, Snapshot>>()

function snapshotCache(store: RemoteConversationStore): Map<string, Snapshot> {
  let cache = snapshots.get(store)
  if (!cache) { cache = new Map(); snapshots.set(store, cache) }
  return cache
}

/** Cursor malformado é erro; snapshot que o PC não tem mais (reinício, LRU) vira um novo, na mesma posição. */
function resolveCursor(raw: string, cache: Map<string, Snapshot>, catalogue: () => string[]): { key: string; offset: number; snapshot: Snapshot; renewed: boolean } {
  if (raw.length > 1024) throw new Error('cursor inválido')
  const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  if (!value || typeof value.key !== 'string' || !Number.isInteger(value.offset) || value.offset < 0) throw new Error('cursor inválido')
  let snapshot = cache.get(value.key)
  let key: string = value.key
  const renewed = !snapshot
  if (snapshot) cache.delete(key)
  else { key = randomUUID(); snapshot = { ids: catalogue() } }
  cache.set(key, snapshot) // o poll mantém a enumeração ativa no LRU
  while (cache.size > 64) cache.delete(cache.keys().next().value!)
  return { key, offset: Math.min(value.offset, snapshot.ids.length), snapshot, renewed }
}

function requestedIds(url: URL): string[] {
  const raw = url.searchParams.get('ids')
  const ids: string[] = raw ? JSON.parse(raw) : []
  if (!Array.isArray(ids) || ids.length > CONVERSATION_IDS_MAX || ids.some((id) => typeof id !== 'string' || !id || id.length > 200)) throw new Error('ids inválidos')
  return ids
}

/** A ordem fica no PC: mover updatedAt nunca retira IDs ainda não enumerados. */
export function conversationPage(store: RemoteConversationStore, url: URL): Record<string, unknown> {
  const limit = pageLimit(url.searchParams.get('limit'))
  const ids = requestedIds(url)
  const cache = snapshotCache(store)
  const raw = url.searchParams.get('before')
  const keep = url.searchParams.get('snapshot')
  const onlyIds = url.searchParams.get('onlyIds') === '1'
  const sorted = store.list().filter((c) => c.id !== 'central').sort(compare)
  const catalogue = (): string[] => sorted.map((c) => c.id)
  const cursor = raw ? resolveCursor(raw, cache, catalogue) : null
  const kept = keep ? resolveCursor(keep, cache, catalogue) : null
  const renewed = !!kept?.renewed
  let key = cursor?.key ?? ''
  let snapshot = cursor?.snapshot
  if (!onlyIds && !cursor && !keep) {
    key = randomUUID()
    snapshot = { ids: sorted.map((c) => c.id) }
    cache.set(key, snapshot)
    // Sessões abandonadas não deixam cópias ilimitadas do catálogo na memória.
    while (cache.size > 64) cache.delete(cache.keys().next().value!)
  }
  let offset = cursor?.offset ?? 0
  const page: RemoteConversationLight[] = []
  if (!onlyIds && cursor) {
    while (offset < cursor.snapshot.ids.length && page.length < limit) {
      const c = store.get(cursor.snapshot.ids[offset++])
      if (c) page.push(c)
    }
  } else if (!onlyIds) {
    page.push(...sorted.slice(0, limit))
    offset = page.length
  }
  const selected = new Map<string, RemoteConversationLight>(page.map((c) => [c.id, c]))
  for (const id of [...ids, ...(!cursor && !onlyIds ? ['central'] : [])]) {
    const c = store.get(id)
    if (c) selected.set(id, c)
  }
  // Poll com snapshot renovado devolve o cursor novo (mesma posição) para o celular trocar o que guardou.
  if (renewed && !cursor) { key = kept!.key; snapshot = kept!.snapshot; offset = kept!.offset }
  const nextCursor = snapshot && offset < snapshot.ids.length && (cursor || !keep || renewed)
    ? Buffer.from(JSON.stringify({ key, offset })).toString('base64url') : null
  return {
    conversations: store.summaries([...selected.values()], false),
    conversationPage: { nextCursor, removed: ids.filter((id) => !store.get(id)) }
  }
}

/** Feed e atualizações por IDs conhecidos em lotes limitados. */
export function centralPage(store: RemoteConversationStore, url: URL): Record<string, unknown> {
  const limit = pageLimit(url.searchParams.get('limit'), 30, 100)
  const central = store.get('central')?.central
  const entries = central?.entries ?? []
  const ids = requestedIds(url)
  if (url.searchParams.get('onlyIds') === '1') {
    const requested = new Set(ids)
    const found = entries.filter((e) => requested.has(e.id))
    return { entries: found, removed: ids.filter((id) => !found.some((e) => e.id === id)) }
  }
  const before = url.searchParams.get('before')
  if (before && before.length > 200) throw new Error('cursor inválido')
  const end = before ? entries.findIndex((e) => e.id === before) : entries.length
  if (end < 0) throw new Error('entrada não encontrada')
  const start = Math.max(0, end - limit)
  return { central: { ...central, entries: entries.slice(start, end), rail: central?.rail ?? [], questions: central?.questions ?? [] }, hasOlder: start > 0 }
}
