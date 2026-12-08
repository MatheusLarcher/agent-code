import { useState } from 'react'

/** Como o usuário deixou a janela de outras branches (lembrado neste PC). */
const KEY = 'agentcode.branches.view.v1'
export interface BranchView { open: boolean; closedW: number; openW: number; listW: number }
export const BRANCH_VIEW_DEFAULT: BranchView = { open: false, closedW: 560, openW: 1160, listW: 300 }

/** A janela de salvar lembra à parte: aberta ou não, e as larguras. */
export const SAVE_VIEW_KEY = 'agentcode.save.view.v1'
export const SAVE_VIEW_DEFAULT: BranchView = { open: false, closedW: 540, openW: 1160, listW: 400 }

function read(storeKey: string, defaults: BranchView): BranchView {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey) ?? '{}') as Partial<Record<keyof BranchView, unknown>>
    const width = (key: 'closedW' | 'openW' | 'listW'): number => {
      const value = saved?.[key]
      return typeof value === 'number' && Number.isFinite(value) ? value : defaults[key]
    }
    return { open: saved?.open === true, closedW: width('closedW'), openW: width('openW'), listW: width('listW') }
  } catch {
    return defaults
  }
}

const clamp = (value: number, min: number, max: number): number => Math.round(Math.max(min, Math.min(max, value)))

export function useBranchView(storeKey = KEY, defaults: BranchView = BRANCH_VIEW_DEFAULT) {
  const [view, setView] = useState(() => read(storeKey, defaults))
  const patch = (next: Partial<BranchView>): void =>
    setView((current) => {
      const merged = { ...current, ...next }
      try { localStorage.setItem(storeKey, JSON.stringify(merged)) } catch { /* só não lembra */ }
      return merged
    })
  const width = view.open ? view.openW : view.closedW
  return {
    open: view.open,
    width,
    listW: clamp(view.listW, 200, Math.max(200, Math.min(520, width - 360))),
    setOpen: (open: boolean): void => patch({ open }),
    setWidth: (value: number): void => {
      const next = clamp(value, view.open ? 700 : 420, window.innerWidth - 48)
      patch(view.open ? { openW: next } : { closedW: next })
    },
    resetWidth: (): void => patch(view.open ? { openW: defaults.openW } : { closedW: defaults.closedW }),
    setListW: (value: number): void => patch({ listW: clamp(value, 200, Math.max(200, Math.min(520, width - 360))) }),
    resetListW: (): void => patch({ listW: defaults.listW })
  }
}

interface ResizerProps {
  className: string
  label: string
  /** Largura no começo do arraste. */
  start(el: HTMLElement): number
  /** `dx` = quanto o ponteiro andou desde o começo. */
  move(from: number, dx: number): void
  reset(): void
}

/** Alça arrastável: ponteiro, setas do teclado e duplo clique para voltar ao padrão. */
export function resizerProps({ className, label, start, move, reset }: ResizerProps) {
  return {
    className,
    role: 'separator' as const,
    'aria-orientation': 'vertical' as const,
    'aria-label': label,
    tabIndex: 0,
    onDoubleClick: reset,
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>): void => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      move(start(event.currentTarget), event.key === 'ArrowRight' ? 20 : -20)
    },
    onPointerDown: (event: React.PointerEvent<HTMLElement>): void => {
      event.preventDefault()
      const el = event.currentTarget
      const x = event.clientX
      const from = start(el)
      el.setPointerCapture?.(event.pointerId)
      const onMove = (e: PointerEvent): void => move(from, e.clientX - x)
      el.addEventListener('pointermove', onMove)
      el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', onMove), { once: true })
    }
  }
}
