import { homedir } from 'node:os'
import { isAbsolute, join, normalize } from 'node:path'
import { readPersistedKv, writePersistedKv } from '../persistence/kvFacade'

/**
 * Onde os projetos do GitHub são copiados (clonados). Padrão fora do OneDrive:
 * `~/AgentCode` (Linux) ou `C:\Users\<nome>\AgentCode` (Windows).
 */
export const CLONE_ROOT_KEY = 'agentcode.clone-root.v1'
export const defaultCloneRoot = (home: string = homedir()): string => join(home, 'AgentCode')

export interface CloneRootDeps { read(key: string): Promise<string | null>; write(key: string, value: string): Promise<void> }
const defaults: CloneRootDeps = { read: readPersistedKv, write: writePersistedKv }

export function validCloneRoot(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 2 || value.length > 1024 || /[\0\r\n]/.test(value)) return null
  return isAbsolute(value) ? normalize(value) : null
}

export async function loadCloneRoot(deps: CloneRootDeps = defaults): Promise<string> {
  const saved = await deps.read(CLONE_ROOT_KEY).catch(() => null)
  return validCloneRoot(saved) ?? defaultCloneRoot()
}

export async function saveCloneRoot(value: unknown, deps: CloneRootDeps = defaults): Promise<string | null> {
  const root = validCloneRoot(value)
  if (!root) return null
  await deps.write(CLONE_ROOT_KEY, root)
  return root
}
