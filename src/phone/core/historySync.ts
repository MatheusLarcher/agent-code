import type { ChatMsg } from './types'

/** Junta páginas por id sem duplicar mensagens recebidas enquanto a rede respondia. */
export function prependHistory(older: ChatMsg[], current: ChatMsg[]): ChatMsg[] {
  const ids = new Set(current.flatMap((m) => m.id ? [m.id] : []))
  return [...older.filter((m) => !m.id || !ids.has(m.id)), ...current]
}

export function reconcileHistory(before: ChatMsg[], current: ChatMsg[], fetched: ChatMsg[], silent: boolean): ChatMsg[] {
  const atStart = new Map(before.filter((m) => m.id).map((m) => [m.id, m]))
  const changed = new Map(current.filter((m) => m.id && atStart.get(m.id) !== m).map((m) => [m.id!, m]))
  let next = fetched.map((m) => m.id && changed.has(m.id) ? changed.get(m.id)! : m)
  if (silent) {
    const first = next.find((m) => m.id && current.some((old) => old.id === m.id))
    if (first) next = prependHistory(current.slice(0, current.findIndex((m) => m.id === first.id)), next)
  }
  const ids = new Set(next.map((m) => m.id).filter(Boolean))
  return [...next, ...current.filter((m) => m.id && changed.has(m.id) && !ids.has(m.id))]
}
