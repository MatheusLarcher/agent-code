import { useSyncExternalStore } from 'react'

/** O "+" de Projetos: menu com as duas origens e a janela dos projetos do GitHub. */
export interface ProjectOriginView {
  menu: { left: number; top: number } | null
  repos: boolean
}
let view: ProjectOriginView = { menu: null, repos: false }
const listeners = new Set<() => void>()
const set = (next: ProjectOriginView): void => { view = next; listeners.forEach((l) => l()) }

export function openProjectOrigin(anchor?: { left: number; bottom: number }): void {
  set({ repos: false, menu: { left: Math.max(8, anchor?.left ?? 16), top: (anchor?.bottom ?? 60) + 6 } })
}
export const closeProjectOrigin = (): void => set({ ...view, menu: null })
export const openGithubRepos = (): void => set({ menu: null, repos: true })
export const closeGithubRepos = (): void => set({ ...view, repos: false })

export function useProjectOrigin(): ProjectOriginView {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => view)
}

/** "mexido há 2 horas" / "mexido ontem", a partir da data do último envio. */
export function pushedLabel(iso: string | null, now: number = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t)) return ''
  const fmt = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' })
  const s = Math.round((t - now) / 1000)
  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]
  for (const [unit, secs] of steps) if (Math.abs(s) >= secs) return `mexido ${fmt.format(Math.round(s / secs), unit)}`
  return 'mexido agora'
}

export function __resetProjectOrigin(): void { view = { menu: null, repos: false } }
