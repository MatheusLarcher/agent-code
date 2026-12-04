import { useEffect, useSyncExternalStore } from 'react'
import type { GitState } from '@shared/git'
import type { GitNetworkInfo } from '@shared/gitNetwork'

/** Local reads are serialized. The main process owns the visible 5-minute fetch queue. */
export type GitStateFetcher = (cwd: string) => Promise<GitState>
const defaultFetcher: GitStateFetcher = (cwd) => window.api?.gitState ? window.api.gitState(cwd) : Promise.resolve({ kind: 'not-repo' })
let fetcher: GitStateFetcher = defaultFetcher
const states = new Map<string, GitState>()
const network = new Map<string, GitNetworkInfo>()
const queue: string[] = []
const fetchRequested = new Set<string>()
let running = false
let generation = 0
const listeners = new Set<() => void>()
const visible = new Map<string, number>()
let unhook: (() => void) | undefined
const emit = (): void => { listeners.forEach((cb) => cb()) }
const online = (): boolean => navigator.onLine !== false && document.visibilityState !== 'hidden'

function syncWatch(): void {
  const active = online()
  void window.api?.gitWatchVisible?.({ paths: active ? [...visible.keys()].slice(0, 100) : [], online: active }).catch(() => undefined)
}

async function pump(): Promise<void> {
  if (running) return
  running = true
  const epoch = generation
  try {
    while (queue.length && epoch === generation) {
      const cwd = queue.shift()!
      if (fetchRequested.delete(cwd) && online() && visible.has(cwd)) {
        // Failures of background checks are quiet; main retains the previous count.
        await window.api?.gitFetch?.(cwd).catch(() => undefined)
      }
      let state: GitState
      try { state = await fetcher(cwd) }
      catch { state = { kind: 'error', message: 'Não deu para ler o estado do git.' } }
      const info = await window.api?.gitNetworkInfo?.(cwd).catch(() => null)
      if (epoch !== generation) return
      states.set(cwd, state)
      if (info) network.set(cwd, info)
      emit()
    }
  } finally { if (epoch === generation) running = false }
}

export function refreshGitState(cwd: string): void {
  if (!cwd || queue.includes(cwd)) return
  queue.push(cwd)
  void pump()
}

/** Expansion is an explicit refresh; periodic/initial fetches remain in main. */
export function refreshGitNetwork(cwd: string): void {
  fetchRequested.add(cwd)
  refreshGitState(cwd)
}

export function refreshVisibleGitStates(): void {
  for (const cwd of visible.keys()) refreshGitState(cwd)
}

function hook(): void {
  if (unhook || typeof window === 'undefined') return
  const focus = (): void => { syncWatch(); refreshVisibleGitStates() }
  const visibility = (): void => { syncWatch(); if (online()) refreshVisibleGitStates() }
  window.addEventListener('focus', focus)
  window.addEventListener('online', visibility)
  window.addEventListener('offline', visibility)
  document.addEventListener('visibilitychange', visibility)
  const offNetwork = window.api?.onGitNetworkChanged?.((cwd) => { if (visible.has(cwd)) refreshGitState(cwd) })
  const offGithub = window.api?.onGithubLoginChanged?.(() => refreshVisibleGitStates())
  unhook = () => {
    window.removeEventListener('focus', focus)
    window.removeEventListener('online', visibility)
    window.removeEventListener('offline', visibility)
    document.removeEventListener('visibilitychange', visibility)
    offNetwork?.(); offGithub?.()
  }
}

function markVisible(cwd: string): () => void {
  visible.set(cwd, (visible.get(cwd) ?? 0) + 1)
  hook()
  syncWatch()
  return () => {
    const n = (visible.get(cwd) ?? 1) - 1
    if (n <= 0) visible.delete(cwd)
    else visible.set(cwd, n)
    syncWatch()
  }
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useGitState(cwd: string | null): GitState | null {
  useEffect(() => {
    if (!cwd) return
    const unmark = markVisible(cwd)
    if (!states.has(cwd)) refreshGitState(cwd)
    return unmark
  }, [cwd])
  return useSyncExternalStore(subscribe, () => cwd ? states.get(cwd) ?? null : null)
}

/** Consumers already using useGitState do not add a second visible reference. */
export function useGitNetworkInfo(cwd: string): GitNetworkInfo | null {
  return useSyncExternalStore(subscribe, () => network.get(cwd) ?? null)
}

export function __resetGitStore(next: GitStateFetcher = defaultFetcher): void {
  generation++
  unhook?.(); unhook = undefined
  fetcher = next
  states.clear(); network.clear(); queue.length = 0; fetchRequested.clear(); visible.clear(); running = false
}

export async function __flushGitQueue(): Promise<void> {
  for (let i = 0; i < 500 && (running || queue.length); i++) await new Promise((r) => setTimeout(r, 1))
}
