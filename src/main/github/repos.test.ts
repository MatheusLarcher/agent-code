// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { fetchReposPage, githubCloneUrl } from './repos'
import { registerGithubReposIpc } from './reposIpc'
import type { FetchLike } from './deviceFlow'

const repo = (n: number, over: Record<string, unknown> = {}) => ({
  id: n, name: `repo${n}`, full_name: `octocat/repo${n}`, private: n % 2 === 0,
  owner: { login: 'octocat' }, clone_url: `https://github.com/octocat/repo${n}.git`, pushed_at: '2026-12-01T00:00:00Z', ...over
})
const reply = (body: unknown, status = 200): ReturnType<FetchLike> =>
  Promise.resolve({ ok: status < 400, status, json: async () => body })

describe('lista de repositórios (API simulada)', () => {
  it('pagina de 100 em 100 e pede todos os tipos de acesso', async () => {
    const urls: string[] = []
    const fetchFn: FetchLike = (url) => { urls.push(url); return reply(Array.from({ length: 100 }, (_, i) => repo(i + 1))) }
    const page = await fetchReposPage('tok', 1, fetchFn)
    expect(page.ok && page.repos.length).toBe(100)
    expect(page.ok && page.hasMore).toBe(true)
    expect(urls[0]).toContain('affiliation=owner,collaborator,organization_member')
    expect(urls[0]).toContain('sort=pushed&per_page=100&page=1')
    const last = await fetchReposPage('tok', 2, () => reply([repo(101)]))
    expect(last.ok && last.hasMore).toBe(false)
  })

  it('descarta item com endereço de outro host ou nome perigoso', async () => {
    const page = await fetchReposPage('tok', 1, () => reply([
      repo(1),
      repo(2, { clone_url: 'https://evil.com/octocat/repo2.git' }),
      repo(3, { name: '..', full_name: 'octocat/..' }),
      repo(4, { full_name: 'other/repo4' }),
      { nada: true }
    ]))
    expect(page.ok && page.repos.map((r) => r.name)).toEqual(['repo1'])
  })

  it('401 = conta desconectada; erro de rede não vaza detalhes', async () => {
    expect(await fetchReposPage('tok', 1, () => reply({}, 401))).toEqual({ ok: false, reason: 'unauthorized' })
    expect(await fetchReposPage('tok', 1, () => Promise.reject(new Error('tok vazou?')))).toEqual({ ok: false, reason: 'network' })
  })

  it('endereço para copiar só https://github.com/<dono>/<repo>', () => {
    expect(githubCloneUrl('o', 'r', 'https://github.com/o/r.git')).toBe('https://github.com/o/r.git')
    expect(githubCloneUrl('o', 'r', 'https://github.com/o/r')).toBe('https://github.com/o/r.git')
    expect(githubCloneUrl('o', 'r', 'https://github.com/x/r.git')).toBeNull()
    expect(githubCloneUrl('o', 'r', 'git@github.com:o/r.git')).toBeNull()
  })
})

describe('fronteira IPC da lista e do clonar', () => {
  function setup(auth: { token: string; login: string } | null = { token: 'tok', login: 'Octocat' }) {
    const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>()
    const clone = vi.fn(async () => ({ ok: true as const, path: '/home/u/AgentCode/repo1', existed: false }))
    registerGithubReposIpc({
      ipcMain: { handle: (c, l) => void handlers.set(c, l) },
      auth: async () => auth,
      fetchFn: () => reply([repo(1), repo(2, { owner: { login: 'empresa' }, full_name: 'empresa/repo2', clone_url: 'https://github.com/empresa/repo2.git' })]),
      clientId: () => 'Iv1.x', loadRoot: async () => '/home/u/AgentCode', saveRoot: async () => null,
      pickDirectory: async () => null, send: vi.fn(), clone, isLocal: async (_root, r) => r.name === 'repo1'
    })
    const call = (c: string, ...a: unknown[]) => handlers.get(`github:${c}`)!(null, ...a)
    return { call, clone }
  }

  it('lista com dono, selo e "já está nesta máquina"; sem token na resposta', async () => {
    const { call } = setup()
    const r = await call('repos', 1) as { ok: true; repos: Array<Record<string, unknown>> }
    expect(r.repos).toEqual([
      expect.objectContaining({ fullName: 'octocat/repo1', mine: true, local: true, private: false }),
      expect.objectContaining({ fullName: 'empresa/repo2', mine: false, local: false, private: true })
    ])
    expect(JSON.stringify(r)).not.toContain('tok')
  })

  it('só clona repositório que veio da lista; entrada inválida e conta desconectada recusadas', async () => {
    const { call, clone } = setup()
    expect(await call('clone', 'octocat/repo1')).toEqual({ ok: false, reason: 'unknown-repo' })
    await call('repos', 1)
    expect(await call('clone', '../x')).toEqual({ ok: false, reason: 'unknown-repo' })
    expect(await call('clone', 42)).toEqual({ ok: false, reason: 'invalid' })
    expect(await call('repos', 0)).toEqual({ ok: false, reason: 'invalid' })
    expect(await call('clone', 'octocat/repo1')).toMatchObject({ ok: true })
    expect(clone).toHaveBeenCalledWith(expect.objectContaining({ name: 'repo1', url: 'https://github.com/octocat/repo1.git', root: '/home/u/AgentCode' }))
    expect(await setup(null).call('repos', 1)).toEqual({ ok: false, reason: 'disconnected' })
  })
})
