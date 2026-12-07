import { useSyncExternalStore } from 'react'

/**
 * Qual janela do git está aberta (uma por vez): a de salvar de um projeto ou
 * a de "falta instalar o git". Quem abre (sinais da lista, botões do topo)
 * não precisa conhecer quem desenha (GitDialogsHost, montado uma vez no App).
 */

export type GitDialog = { kind: 'save'; cwd: string } | { kind: 'network'; cwd: string; mode: 'push' | 'pull' } | { kind: 'branches'; cwd: string } | { kind: 'install' } | null

let current: GitDialog = null
const listeners = new Set<() => void>()

function set(next: GitDialog): void {
  current = next
  for (const listener of listeners) listener()
}

export const openGitSave = (cwd: string): void => set({ kind: 'save', cwd })
export const openGitNetwork = (cwd: string, mode: 'push' | 'pull'): void => set({ kind: 'network', cwd, mode })
export const openGitBranches = (cwd: string): void => set({ kind: 'branches', cwd })
export const openGitInstall = (): void => set({ kind: 'install' })
export const closeGitDialog = (): void => set(null)

export function useGitDialog(): GitDialog {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current
  )
}
