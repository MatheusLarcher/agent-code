import { realpath } from 'node:fs/promises'
import { relative, isAbsolute, sep } from 'node:path'

export interface GitBusySession {
  liveOptions(): { cwd?: string }
  isTurnActive(): boolean
  hasBackgroundWork(): boolean
}
function contains(parent: string, child: string): boolean {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
}
/** Root is the git toplevel, not the untrusted renderer alias/subdirectory. */
export async function isGitProjectBusy(root: string, sessions: Iterable<GitBusySession>): Promise<boolean> {
  const canonical = await realpath(root)
  for (const session of sessions) {
    if (!session.isTurnActive() && !session.hasBackgroundWork()) continue
    const cwd = session.liveOptions().cwd
    if (!cwd) return true // Unknown active project: fail closed.
    const path = await realpath(cwd).catch(() => null)
    if (!path) return true
    if (contains(canonical, path) || contains(path, canonical)) return true
  }
  return false
}
