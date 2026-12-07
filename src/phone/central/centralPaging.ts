import { useEffect, useState } from 'react'
import type { RemoteCentral, RemoteCentralEntry as CentralEntry } from '@shared/central'
import { client } from '../app/runtime'
import { CENTRAL_CONV_ID } from '../core/client'
import { idsQuery } from '../core/conversationPaging'

interface CentralPage { central: RemoteCentral; hasOlder: boolean }
let pending: Promise<void> | undefined
export const centralPageState = { hasOlder: false, loaded: false }

/** O poll não cancela uma página anterior em voo. Pedidos manuais aguardam o poll. */
export async function fetchCentral(older = false): Promise<void> {
  if (pending) {
    if (!older) return pending
    await pending.catch(() => undefined)
    return fetchCentral(true)
  }
  const request = readCentral(older)
  pending = request
  try { await request } finally { if (pending === request) pending = undefined }
}

/** Páginas extras que o poll baixa sozinho para reencontrar o feed já carregado; o resto é pelo botão. */
const MAX_CATCHUP_PAGES = 2
const MAX_REFRESH_IDS = 100

/** Entradas que ainda mudam no PC: pedido esperando destino e resposta em andamento. */
const isMutable = (e: CentralEntry): boolean =>
  (e.kind === 'request' && (e.state === 'routing' || e.state === 'asking')) || (e.kind === 'reply' && e.activity?.done === false)

async function readCentral(older: boolean): Promise<void> {
  const previous = client.state.conversations.find((c) => c.id === CENTRAL_CONV_ID)?.central
  const first = previous?.entries[0]?.id
  if (older && !first) return
  let page = await client.request<CentralPage>(`/api/central${older ? `?before=${encodeURIComponent(first!)}` : ''}`)
  let received = page.central.entries
  const last = previous?.entries.at(-1)?.id
  const cursors = new Set<string>()
  const overlaps = (): boolean => received.some((e) => e.id === last)
  let extra = 0
  while (!older && last && page.hasOlder && !overlaps() && extra < MAX_CATCHUP_PAGES) {
    const before = received[0]?.id
    if (!before || cursors.has(before)) break
    cursors.add(before)
    extra++
    page = await client.request<CentralPage>(`/api/central?before=${encodeURIComponent(before)}`)
    if (!page.central.entries.length) break
    received = [...page.central.entries, ...received]
  }
  // Sem sobreposição dentro do teto, volta à janela recente (sem buraco no meio do feed);
  // o intervalo anterior fica atrás do botão "Mostrar mensagens anteriores".
  const gap = !older && !!last && page.hasOlder && !overlaps()
  client.store.set((s) => ({ conversations: s.conversations.map((c) => {
    if (c.id !== CENTRAL_CONV_ID) return c
    const existing = gap ? [] : c.central?.entries ?? []
    const merged = new Map((older ? [...received, ...existing] : [...existing, ...received]).map((e) => [e.id, e]))
    return { ...c, central: { ...page.central, entries: [...merged.values()] } }
  }) }))
  if (older || gap || !centralPageState.loaded) centralPageState.hasOlder = page.hasOlder
  centralPageState.loaded = true
  if (!older) await refreshMutable(new Set(received.map((e) => e.id)))
}

/** Atualiza só as entradas antigas já carregadas que ainda mudam, em um pedido limitado por IDs. */
async function refreshMutable(fresh: Set<string>): Promise<void> {
  const entries = client.state.conversations.find((c) => c.id === CENTRAL_CONV_ID)?.central?.entries ?? []
  const ids = entries.filter((e) => !fresh.has(e.id) && isMutable(e)).map((e) => e.id).slice(-MAX_REFRESH_IDS)
  if (!ids.length) return
  try {
    const data = await client.request<{ entries: CentralEntry[]; removed: string[] }>(`/api/central?onlyIds=1&${idsQuery(ids)}`)
    const updated = new Map((data.entries ?? []).map((e) => [e.id, e]))
    const removed = new Set(data.removed ?? [])
    client.store.set((s) => ({ conversations: s.conversations.map((c) => c.id !== CENTRAL_CONV_ID || !c.central ? c : {
      ...c, central: { ...c.central, entries: c.central.entries.filter((e) => !removed.has(e.id)).map((e) => updated.get(e.id) ?? e) }
    }) }))
  } catch { /* o próximo poll tenta de novo */ }
}

/** Só a aba aberta consulta o feed, incluindo ao voltar a conexão. */
export function useCentralPaging(): { hasOlder: boolean; loading: boolean; error: boolean; more: () => void } {
  const [state, setState] = useState({ hasOlder: centralPageState.hasOlder, loading: !centralPageState.loaded, error: false })
  useEffect(() => {
    let active = true
    const refresh = (): void => {
      // PC antigo: o feed vem inteiro no /api/state, sem rota própria.
      if (client.state.loaded && !client.paged) { if (active) setState((s) => ({ ...s, loading: false })); return }
      void fetchCentral().then(() => {
        if (active) setState((s) => ({ ...s, hasOlder: centralPageState.hasOlder, ...(!centralPageState.hasOlder ? { error: false } : {}), loading: false }))
      }, () => { if (active && !centralPageState.loaded) setState((s) => ({ ...s, loading: false, error: true })) })
    }
    refresh()
    const timer = setInterval(refresh, 4000)
    return () => { active = false; clearInterval(timer) }
  }, [])
  return { ...state, more: () => {
    if (state.loading) return
    setState((s) => ({ ...s, loading: true, error: false }))
    void fetchCentral(centralPageState.loaded).then(() => setState({ hasOlder: centralPageState.hasOlder, loading: false, error: false }),
      () => setState((s) => ({ ...s, loading: false, error: true })))
  } }
}
