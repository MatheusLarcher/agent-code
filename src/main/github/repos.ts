import { z } from 'zod'
import type { FetchLike } from './deviceFlow'

/** Uma página de `GET /user/repos` (próprios, de colaborador e de organização). */
export const REPOS_PER_PAGE = 100
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const NAME = /^[A-Za-z0-9._-]{1,100}$/

const repoSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().regex(NAME),
  full_name: z.string().max(140),
  private: z.boolean(),
  owner: z.object({ login: z.string().regex(OWNER) }),
  clone_url: z.string().max(300),
  pushed_at: z.string().max(40).nullable().optional()
})

export interface GithubRepo {
  id: number
  name: string
  owner: string
  fullName: string
  private: boolean
  /** Sempre `https://github.com/<dono>/<repo>.git`, montado e conferido aqui. */
  cloneUrl: string
  pushedAt: string | null
}

/** A URL que a API devolveu tem que ser exatamente a do repositório no github.com. */
export function githubCloneUrl(owner: string, name: string, apiUrl: string): string | null {
  if (!OWNER.test(owner) || !NAME.test(name)) return null
  const expected = `https://github.com/${owner}/${name}.git`
  return apiUrl === expected || apiUrl === expected.slice(0, -4) ? expected : null
}

export type ReposPage =
  | { ok: true; repos: GithubRepo[]; hasMore: boolean }
  | { ok: false; reason: 'unauthorized' | 'network' }

export async function fetchReposPage(token: string, page: number, fetchFn: FetchLike, signal?: AbortSignal): Promise<ReposPage> {
  const url = `https://api.github.com/user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=${REPOS_PER_PAGE}&page=${page}`
  try {
    const res = await fetchFn(url, {
      method: 'GET', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'Agent-Code', 'X-GitHub-Api-Version': '2022-11-28' }
    })
    if (res.status === 401) return { ok: false, reason: 'unauthorized' }
    if (!res.ok) return { ok: false, reason: 'network' }
    const body: unknown = await res.json()
    if (!Array.isArray(body)) return { ok: false, reason: 'network' }
    const repos: GithubRepo[] = []
    for (const item of body.slice(0, REPOS_PER_PAGE)) {
      const parsed = repoSchema.safeParse(item)
      if (!parsed.success) continue // item estranho não derruba a lista
      const r = parsed.data
      const cloneUrl = githubCloneUrl(r.owner.login, r.name, r.clone_url)
      if (!cloneUrl || r.full_name !== `${r.owner.login}/${r.name}`) continue
      repos.push({ id: r.id, name: r.name, owner: r.owner.login, fullName: r.full_name, private: r.private, cloneUrl, pushedAt: r.pushed_at ?? null })
    }
    return { ok: true, repos, hasMore: body.length >= REPOS_PER_PAGE }
  } catch {
    return { ok: false, reason: 'network' }
  }
}
