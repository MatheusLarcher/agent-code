import type { GitWatchVisibleRequest } from '../../shared/gitNetwork'

export interface GitFetchQueueDeps {
  fetch(cwd: string): Promise<{ ok: boolean }>
  changed(cwd: string): void
  paused(): boolean
  now?: () => number
  intervalMs?: number
}
/** One process at a time; pending work is derived from the current visible set. */
export function createGitFetchQueue(deps: GitFetchQueueDeps) {
  let paths = new Set<string>()
  let online = false
  let disposed = false
  let active = false
  const last = new Map<string, number>()
  const now = deps.now ?? Date.now
  const interval = deps.intervalMs ?? 300_000
  async function pump(): Promise<void> {
    if (disposed || active || !online || deps.paused()) return
    const path = [...paths].find((cwd) => now() - (last.get(cwd) ?? -Infinity) >= interval)
    if (!path) return
    active = true
    last.set(path, now())
    try {
      const result = await deps.fetch(path)
      if (!disposed && paths.has(path) && result.ok) deps.changed(path)
    } catch { /* Quiet offline/network failure: retain the last count. */ }
    finally { active = false; if (!disposed) void pump() }
  }
  const timer = setInterval(() => void pump(), 1000)
  timer.unref?.()
  return {
    watch(request: GitWatchVisibleRequest): void {
      paths = new Set(request.paths)
      online = request.online
      // Bound memory to visible paths (do not accumulate projects forever).
      for (const key of last.keys()) if (!paths.has(key)) last.delete(key)
      void pump()
    },
    pump,
    dispose(): void { disposed = true; paths.clear(); last.clear(); clearInterval(timer) }
  }
}
