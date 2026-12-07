import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { GitState } from '@shared/git'
import type { GitBranchesResult, GitOtherBranch } from '@shared/gitBranches'

/** O que há em outras branches, por pasta, e o que a pessoa já viu (guardado neste PC). */
const KEY = 'agentcode.git-branches.v1'
type Marks = Record<string, { seen: Record<string, string>; known: Record<string, string> }>
const results = new Map<string, GitBranchesResult>()
const loaded = new Map<string, GitState>()
const listeners = new Set<() => void>()
const newsListeners = new Set<(cwd: string, text: string) => void>()
let version = 0
const emit = (): void => { version++; listeners.forEach((cb) => cb()) }
const subscribe = (cb: () => void): (() => void) => { listeners.add(cb); return () => { listeners.delete(cb) } }

function readMarks(): Marks {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return value && typeof value === 'object' ? value : {}
  } catch { return {} }
}
function writeMarks(marks: Marks): void {
  try { localStorage.setItem(KEY, JSON.stringify(marks)) } catch { /* sem espaço: só perde a marca */ }
}
const markKey = (cwd: string): string => `${cwd}|${results.get(cwd)?.current ?? ''}`

export function newsText(cwd: string, branch: GitOtherBranch): string {
  const project = cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd
  const author = branch.commits[0]?.author.split(' ')[0] || 'Alguém'
  return `${author} enviou commit para ${branch.name} (${project}). Clique para ver.`
}

/** Avisa só o que mudou depois da primeira leitura da pasta. */
function announce(cwd: string, result: GitBranchesResult): void {
  const marks = readMarks()
  const key = markKey(cwd)
  const first = !marks[key]
  const entry = marks[key] ?? { seen: {}, known: {} }
  for (const branch of result.branches) {
    if (entry.known[branch.name] === branch.tip) continue
    entry.known[branch.name] = branch.tip
    if (!first) newsListeners.forEach((cb) => cb(cwd, newsText(cwd, branch)))
  }
  marks[key] = entry
  writeMarks(marks)
}

export async function loadOtherBranches(cwd: string): Promise<void> {
  const result = await window.api?.gitBranches?.(cwd).catch(() => null)
  if (!result) return
  results.set(cwd, result)
  announce(cwd, result)
  emit()
}

export function isSeen(cwd: string, branch: GitOtherBranch): boolean {
  return readMarks()[markKey(cwd)]?.seen[branch.name] === branch.tip
}

export function markSeen(cwd: string, branch: GitOtherBranch): void {
  const marks = readMarks()
  const entry = marks[markKey(cwd)] ?? { seen: {}, known: {} }
  entry.seen[branch.name] = branch.tip
  marks[markKey(cwd)] = entry
  writeMarks(marks)
  emit()
}

/**
 * Relê quando o estado do git da pasta é relido (inclusive depois da busca
 * automática). Com `state` null só consulta o que já foi lido.
 */
export function useOtherBranches(cwd: string, state: GitState | null): GitBranchesResult | null {
  useEffect(() => {
    if (state?.kind !== 'repo' || !state.hasOrigin || loaded.get(cwd) === state) return
    loaded.set(cwd, state)
    void loadOtherBranches(cwd)
  }, [cwd, state])
  useSyncExternalStore(subscribe, () => version)
  return results.get(cwd) ?? null
}

export function useBranchNews(onNews: (cwd: string, text: string) => void): void {
  const latest = useRef(onNews)
  latest.current = onNews
  useEffect(() => {
    const cb = (cwd: string, text: string): void => latest.current(cwd, text)
    newsListeners.add(cb)
    return () => { newsListeners.delete(cb) }
  }, [])
}
