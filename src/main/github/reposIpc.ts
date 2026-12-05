import { z } from 'zod'
import {
  GithubReposChannels, type GithubCloneResult, type GithubRepoView, type GithubReposResult
} from '../../shared/githubRepos'
import { cloneRepository, resolveCloneTarget, safeRepoDirName } from '../git/gitClone'
import type { FetchLike } from './deviceFlow'
import { fetchReposPage, type GithubRepo } from './repos'

export interface ReposIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  auth: () => Promise<{ token: string; login: string } | null>
  fetchFn: FetchLike
  clientId: () => string
  loadRoot: () => Promise<string>
  saveRoot: (value: unknown) => Promise<string | null>
  pickDirectory: (current: string) => Promise<string | null>
  send: (channel: string, payload: unknown) => void
  clone?: typeof cloneRepository
  isLocal?: (root: string, repo: GithubRepo) => Promise<boolean>
}

const pageArgs = z.tuple([z.number().int().min(1).max(100)])
const cloneArgs = z.tuple([z.string().min(3).max(140)])
const noArgs = z.tuple([])

const defaultIsLocal = async (root: string, repo: GithubRepo): Promise<boolean> => {
  const name = safeRepoDirName(repo.name)
  if (!name) return false
  return (await resolveCloneTarget(root, name, repo.cloneUrl).catch(() => null))?.kind === 'existing'
}

/** Endereço para copiar só sai da lista que o próprio main recebeu da API. */
export function registerGithubReposIpc(deps: ReposIpcDeps): void {
  const known = new Map<string, GithubRepo>()
  const clone = deps.clone ?? cloneRepository
  const isLocal = deps.isLocal ?? defaultIsLocal
  let running: AbortController | null = null

  deps.ipcMain.handle(GithubReposChannels.list, async (_e, ...args): Promise<GithubReposResult> => {
    const parsed = pageArgs.safeParse(args)
    if (!parsed.success) return { ok: false, reason: 'invalid' }
    const auth = await deps.auth().catch(() => null)
    if (!auth) return { ok: false, reason: 'disconnected' }
    const page = await fetchReposPage(auth.token, parsed.data[0], deps.fetchFn)
    if (!page.ok) return { ok: false, reason: page.reason === 'unauthorized' ? 'disconnected' : 'network' }
    const root = await deps.loadRoot()
    if (parsed.data[0] === 1) known.clear()
    const repos: GithubRepoView[] = []
    for (const repo of page.repos) {
      known.set(repo.fullName.toLowerCase(), repo)
      repos.push({
        fullName: repo.fullName, name: repo.name, owner: repo.owner, private: repo.private, pushedAt: repo.pushedAt,
        mine: repo.owner.toLowerCase() === auth.login.toLowerCase(), local: await isLocal(root, repo)
      })
    }
    return { ok: true, repos, hasMore: page.hasMore, root, clientId: deps.clientId() }
  })

  deps.ipcMain.handle(GithubReposChannels.clone, async (_e, ...args): Promise<GithubCloneResult> => {
    const parsed = cloneArgs.safeParse(args)
    if (!parsed.success) return { ok: false, reason: 'invalid' }
    const repo = known.get(parsed.data[0].toLowerCase())
    if (!repo) return { ok: false, reason: 'unknown-repo' }
    if (running) return { ok: false, reason: 'busy' }
    const auth = await deps.auth().catch(() => null)
    if (!auth) return { ok: false, reason: 'disconnected' }
    const controller = new AbortController()
    running = controller
    try {
      return await clone({
        root: await deps.loadRoot(), name: repo.name, url: repo.cloneUrl, token: auth.token, signal: controller.signal,
        onProgress: (p) => deps.send(GithubReposChannels.cloneProgress, { fullName: repo.fullName, percent: p.percent })
      })
    } catch {
      return { ok: false, reason: 'failed' }
    } finally {
      if (running === controller) running = null
    }
  })

  deps.ipcMain.handle(GithubReposChannels.cloneCancel, (_e, ...args): void => {
    if (noArgs.safeParse(args).success) running?.abort()
  })
  deps.ipcMain.handle(GithubReposChannels.cloneRoot, async (_e, ...args): Promise<string> =>
    noArgs.safeParse(args).success ? deps.loadRoot() : '')
  deps.ipcMain.handle(GithubReposChannels.pickCloneRoot, async (_e, ...args): Promise<string | null> => {
    if (!noArgs.safeParse(args).success) return null
    const picked = await deps.pickDirectory(await deps.loadRoot()).catch(() => null)
    return picked ? deps.saveRoot(picked) : null
  })
}
