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

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useGitDialog(): GitDialog {
  return useSyncExternalStore(subscribe, () => current)
}

/**
 * Operação do git em andamento por pasta (baixar, enviar, trazer branch). Mora
 * aqui e não na janela para continuar com a janela fechada; uma por vez por
 * pasta: a seguinte espera a anterior terminar.
 */
const working = new Map<string, { label: string; settled: Promise<unknown> }>()

export function gitWork<T>(cwd: string, label: string, job: () => Promise<T>): Promise<T> {
  const run = (working.get(cwd)?.settled ?? Promise.resolve()).then(job)
  const entry = { label, settled: run.catch(() => undefined) }
  working.set(cwd, entry)
  for (const listener of listeners) listener()
  void entry.settled.then(() => {
    if (working.get(cwd) !== entry) return
    working.delete(cwd)
    for (const listener of listeners) listener()
  })
  return run
}

/** Texto do que está rodando nesta pasta ("Baixando atualizações…"), ou undefined. */
export function useGitWorking(cwd: string): string | undefined {
  return useSyncExternalStore(subscribe, () => working.get(cwd)?.label)
}
