import { useEffect, useSyncExternalStore } from 'react'
import type { GitState } from '@shared/git'

/**
 * O estado do git de cada projeto visível, para os sinais ●N ↑N ↓N.
 *
 * - Uma fila, um projeto por vez: nunca dispara o git de todos juntos.
 * - Só projetos visíveis (quem está montado chama `useGitState`).
 * - Atualiza ao aparecer, quando a janela volta a ter foco e quando alguém
 *   pede (`refreshGitState`: ao expandir, fim de turno, depois de salvar).
 */

export type GitStateFetcher = (cwd: string) => Promise<GitState>

const defaultFetcher: GitStateFetcher = (cwd) =>
  window.api?.gitState ? window.api.gitState(cwd) : Promise.resolve({ kind: 'not-repo' })

let fetcher: GitStateFetcher = defaultFetcher
const states = new Map<string, GitState>()
const queue: string[] = []
let running = false
const listeners = new Set<() => void>()
const visible = new Map<string, number>()
let focusHooked = false

function emit(): void {
  for (const listener of listeners) listener()
}

async function pump(): Promise<void> {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const cwd = queue.shift()!
      let state: GitState
      try {
        state = await fetcher(cwd)
      } catch {
        state = { kind: 'error', message: 'Não deu para ler o estado do git.' }
      }
      states.set(cwd, state)
      emit()
    }
  } finally {
    running = false
  }
}

/** Põe na fila (sem repetir quem já está esperando). */
export function refreshGitState(cwd: string): void {
  if (!cwd || queue.includes(cwd)) return
  queue.push(cwd)
  void pump()
}

/** Todos os projetos visíveis, um por vez. */
export function refreshVisibleGitStates(): void {
  for (const cwd of visible.keys()) refreshGitState(cwd)
}

function hookFocus(): void {
  if (focusHooked || typeof window === 'undefined') return
  focusHooked = true
  window.addEventListener('focus', refreshVisibleGitStates)
}

function markVisible(cwd: string): () => void {
  visible.set(cwd, (visible.get(cwd) ?? 0) + 1)
  hookFocus()
  return () => {
    const n = (visible.get(cwd) ?? 1) - 1
    if (n <= 0) visible.delete(cwd)
    else visible.set(cwd, n)
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Estado conhecido de `cwd` (null = ainda não leu). `cwd` vazio = não acompanha. */
export function useGitState(cwd: string | null): GitState | null {
  useEffect(() => {
    if (!cwd) return undefined
    const unmark = markVisible(cwd)
    if (!states.has(cwd)) refreshGitState(cwd)
    return unmark
  }, [cwd])
  return useSyncExternalStore(subscribe, () => (cwd ? states.get(cwd) ?? null : null))
}

/** Para o teste. */
export function __resetGitStore(next: GitStateFetcher = defaultFetcher): void {
  fetcher = next
  states.clear()
  queue.length = 0
  visible.clear()
  running = false
}

/** Para o teste: espera a fila esvaziar. */
export async function __flushGitQueue(): Promise<void> {
  for (let i = 0; i < 500 && (running || queue.length); i++) await new Promise((r) => setTimeout(r, 1))
}
