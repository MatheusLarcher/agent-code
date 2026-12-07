import { useState } from 'react'
import './boardDone.css'

/**
 * A coluna Concluído resumida: cada cartão numa linha (a setinha abre), todos de
 * uma vez pelo topo, e a coluna inteira recolhida numa tira (lembrada neste PC).
 */
const KEY = 'agentcode.board.done-small.v1'

function readSmall(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function DoneToggle({ compact, onClick }: { compact: boolean; onClick: () => void }): JSX.Element {
  return (
    <button type="button" className="board-done-toggle" aria-expanded={!compact} aria-label={compact ? 'Expandir cartão' : 'Resumir cartão'} onClick={onClick}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 4.5 6 8l3.5-3.5" />
      </svg>
    </button>
  )
}

export function DoneStrip({ label, count, onClick }: { label: string; count: number; onClick: () => void }): JSX.Element {
  return (
    <button type="button" className="board-done-strip" aria-label={`Expandir a coluna ${label}, ${count} tarefas`} data-tip="Expandir a coluna" onClick={onClick}>
      <span aria-hidden="true">«</span>
      <span className="board-key done" aria-hidden="true" />
      <b>{count}</b>
      <em>{label}</em>
    </button>
  )
}

export function useDoneColumn() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [small, setSmallState] = useState(readSmall)
  const setSmall = (next: boolean): void => {
    setSmallState(next)
    try { localStorage.setItem(KEY, next ? '1' : '0') } catch { /* só não lembra */ }
  }
  const toggle = (id: string): void =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  return {
    small,
    setSmall,
    toggle,
    isOpen: (id: string): boolean => open.has(id),
    className: (items: readonly { id: string }[]): string =>
      small ? ' done-small' : items.some((i) => open.has(i.id)) ? ' done-open' : ' done-compact',
    controls: (items: readonly { id: string }[]): JSX.Element => {
      const all = items.length > 0 && items.every((i) => open.has(i.id))
      return (
        <span className="board-done-controls">
          {items.length > 0 && (
            <button type="button" onClick={() => setOpen(all ? new Set() : new Set(items.map((i) => i.id)))}>
              {all ? 'Resumir' : 'Expandir'}
            </button>
          )}
          <button type="button" aria-label="Recolher a coluna Concluído" data-tip="Recolher a coluna" onClick={() => setSmall(true)}>»</button>
        </span>
      )
    }
  }
}
