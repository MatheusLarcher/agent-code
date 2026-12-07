// @vitest-environment node
import { createServer, get, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GitRepoState } from '../../shared/git'
import { clearGitStateCache, rememberGitState, type GitCacheEntry } from '../git/gitStateCache'
import { serveGitSignals } from './gitSignalsRoute'

let server: Server | null = null
afterEach(async () => {
  clearGitStateCache()
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
  server = null
})

type Read = (cwd: string) => GitCacheEntry | null

async function call(roots: string[], query: string, read?: Read): Promise<{ status: number; cache: string; body: unknown }> {
  server = createServer((req, res) => serveGitSignals(new URL(req.url ?? '/', 'http://x'), res, roots, read))
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  return new Promise((resolve) => {
    get(`http://127.0.0.1:${port}/api/git-signals${query}`, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, cache: String(res.headers['cache-control']), body: JSON.parse(text) }))
    })
  })
}
const q = (cwd: string): string => `?cwd=${encodeURIComponent(cwd)}`
const repo = (changed: number, ahead: number, behind: number): GitRepoState => ({
  kind: 'repo', root: '/p', branch: 'main', detached: false, hasCommits: true, hasOrigin: true, upstream: 'origin/main', ahead, behind, changed
})

describe('/api/git-signals', () => {
  it('projeto conhecido com leitura no PC: os três números, sem cache HTTP', async () => {
    rememberGitState('/home/u/Loja', repo(3, 1, 2), 99)
    const r = await call(['/home/u/Loja'], q('/home/u/loja/'))
    expect(r.status).toBe(200)
    expect(r.cache).toBe('no-store')
    expect(r.body).toEqual({ signals: { changed: 3, ahead: 1, behind: 2 } })
  })

  it('lê o cache pela raiz conhecida e nunca roda git', async () => {
    const read = vi.fn<Read>(() => ({ changed: 0, ahead: 4, behind: 0, at: 1 }))
    const r = await call(['/home/u/Loja'], q('/home/u/Loja'), read)
    expect(read).toHaveBeenCalledWith('/home/u/Loja')
    expect(r.body).toEqual({ signals: { changed: 0, ahead: 4, behind: 0 } })
  })

  it('pasta que o PC não mostra ao celular: 403, sem ler o cache', async () => {
    const read = vi.fn<Read>(() => null)
    const r = await call(['/home/u/Loja'], q('/etc'), read)
    expect(r.status).toBe(403)
    expect(read).not.toHaveBeenCalled()
  })

  it('cwd ausente, relativo ou com \\0: 400', async () => {
    for (const query of ['', q(''), q('relativo/pasta'), q('/home/u/Loja\0x')]) {
      const r = await call(['/home/u/Loja'], query)
      expect(r.status).toBe(400)
      await new Promise<void>((res) => server!.close(() => res()))
      server = null
    }
  })

  it('sem leitura no PC ou pasta que não é repositório: signals null', async () => {
    expect((await call(['/home/u/Nova'], q('/home/u/Nova'))).body).toEqual({ signals: null })
  })

  it('Sandbox: signals null mesmo com leitura no cache', async () => {
    const sandbox = '/home/u/.agent/sandbox/2026-12-04_08-52_ab12'
    const read = vi.fn<Read>(() => ({ changed: 5, ahead: 0, behind: 0, at: 1 }))
    const r = await call([sandbox], q(sandbox), read)
    expect(r.body).toEqual({ signals: null })
    expect(read).not.toHaveBeenCalled()
  })
})
