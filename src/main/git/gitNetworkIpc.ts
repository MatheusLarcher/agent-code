import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { GIT_MESSAGE_MAX_CHARS, GIT_SAVE_MAX_FILES } from '../../shared/git'
import { GitNetworkChannels, type GitNetworkInfo } from '../../shared/gitNetwork'
import { GitBranchChannels } from '../../shared/gitBranches'
import { readFileDiff } from './gitBranchDiff'
import { readWorkingDiff } from './gitWorkingDiff'
import { bringBranch, listOtherBranches } from './gitBranches'
import { createGitFetchQueue } from './gitFetchQueue'
import { networkFailure, type GitNetwork } from './gitNetwork'
import { rememberGitState } from './gitStateCache'

const Folder = z.string().min(1).max(4096).refine((s) => isAbsolute(s) && !s.includes('\0'))
const File = z.string().min(1).max(4096).refine((s) => !isAbsolute(s) && !s.includes('\0') && !s.split(/[\\/]/).includes('..'))
const Save = z.strictObject({ cwd: Folder, files: z.array(File).min(1).max(GIT_SAVE_MAX_FILES), message: z.string().trim().min(1).max(GIT_MESSAGE_MAX_CHARS) })
const Diff = z.strictObject({ cwd: Folder, name: z.string().min(1).max(255), path: File, from: File.optional() })
const Watch = z.strictObject({ paths: z.array(Folder).max(100), online: z.boolean() })
const noInfo: GitNetworkInfo = { github: false, connected: false, canPush: false, hasOrigin: false, needsUpstream: false }
export interface GitNetworkIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  network: GitNetwork
  busy?(root: string): Promise<boolean>
  paused(): boolean
  changed(cwd: string): void
}
export function registerGitNetworkIpc(deps: GitNetworkIpcDeps): { dispose(): void } {
  // Buscas automáticas também atualizam o que o celular lê (só leitura; o celular nunca dispara busca).
  const fetchAndRemember: GitNetwork['fetch'] = async (cwd) => {
    const result = await deps.network.fetch(cwd)
    rememberGitState(cwd, result.state)
    return result
  }
  const queue = createGitFetchQueue({ fetch: fetchAndRemember, paused: deps.paused, changed: deps.changed })
  deps.ipcMain.handle(GitNetworkChannels.info, async (_event, cwd) => {
    const parsed = Folder.safeParse(cwd)
    if (!parsed.success) return noInfo
    try { return await deps.network.info(parsed.data) } catch { return noInfo }
  })
  for (const [channel, action] of [
    [GitNetworkChannels.fetch, deps.network.fetch], [GitNetworkChannels.pull, deps.network.pull], [GitNetworkChannels.push, deps.network.push]
  ] as const) {
    deps.ipcMain.handle(channel, async (_event, cwd) => {
      const parsed = Folder.safeParse(cwd)
      if (!parsed.success) return networkFailure('invalid-input')
      try {
        const result = await action(parsed.data)
        rememberGitState(parsed.data, result.state)
        deps.changed(parsed.data)
        return result
      } catch { return networkFailure('operation-failed') }
    })
  }
  deps.ipcMain.handle(GitNetworkChannels.saveAndPush, async (_event, request) => {
    const parsed = Save.safeParse(request)
    if (!parsed.success) return networkFailure('invalid-input')
    try {
      const result = await deps.network.saveAndPush(parsed.data)
      rememberGitState(parsed.data.cwd, result.state)
      deps.changed(parsed.data.cwd)
      return result
    } catch { return networkFailure('operation-failed') }
  })
  deps.ipcMain.handle(GitBranchChannels.list, (_event, cwd) => {
    const parsed = Folder.safeParse(cwd)
    return parsed.success ? listOtherBranches(parsed.data) : { current: null, branches: [], quiet: [] }
  })
  deps.ipcMain.handle(GitBranchChannels.bring, async (_event, cwd, name) => {
    const folder = Folder.safeParse(cwd)
    const branch = z.string().min(1).max(255).safeParse(name)
    if (!folder.success || !branch.success) return { ok: false, code: 'invalid-input' }
    try {
      // Sem como saber se o agente trabalha, não mexe.
      const result = await bringBranch(folder.data, branch.data, deps.busy ?? (async () => true))
      if (result.ok) deps.changed(folder.data)
      return result
    } catch { return { ok: false, code: 'failed' } }
  })
  deps.ipcMain.handle(GitBranchChannels.diff, (_event, cwd, name, path, from) => {
    const parsed = Diff.safeParse({ cwd, name, path, from })
    if (!parsed.success) return { ok: false, hunks: [], truncated: false }
    const request = parsed.data
    return readFileDiff(request.cwd, request.name, request.path, request.from)
  })
  deps.ipcMain.handle(GitBranchChannels.workingDiff, (_event, cwd, path) => {
    const parsed = z.strictObject({ cwd: Folder, path: File }).safeParse({ cwd, path })
    return parsed.success ? readWorkingDiff(parsed.data.cwd, parsed.data.path) : { ok: false, hunks: [], truncated: false }
  })
  deps.ipcMain.handle(GitNetworkChannels.watchVisible, (_event, request) => {
    const parsed = Watch.safeParse(request)
    if (!parsed.success) return { ok: false }
    queue.watch(parsed.data)
    return { ok: true }
  })
  return { dispose: () => queue.dispose() }
}
