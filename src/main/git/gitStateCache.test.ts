// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GitChannels, type GitRepoState } from '../../shared/git'
import { GitNetworkChannels, type GitNetworkResult } from '../../shared/gitNetwork'
import type { GitNetwork } from './gitNetwork'
import { registerGitIpc } from './gitIpc'
import { registerGitNetworkIpc } from './gitNetworkIpc'
import { clearGitStateCache, readGitSignals, rememberGitState } from './gitStateCache'

const repo = (changed: number, ahead: number, behind: number): GitRepoState => ({
  kind: 'repo', root: '/p', branch: 'main', detached: false, hasCommits: true, hasOrigin: true, upstream: 'origin/main', ahead, behind, changed
})

afterEach(() => clearGitStateCache())

describe('gitStateCache', () => {
  it('guarda só os números do repositório, com a hora da leitura', () => {
    rememberGitState('/home/u/Loja', repo(3, 1, 2), 1000)
    expect(readGitSignals('/home/u/Loja')).toEqual({ changed: 3, ahead: 1, behind: 2, at: 1000 })
  })

  it('o mesmo projeto com barra final, `\\` ou outra caixa é a mesma entrada', () => {
    rememberGitState('C:\\GitHub\\Loja', repo(1, 0, 0), 1)
    expect(readGitSignals('c:/github/loja/')).toMatchObject({ changed: 1 })
  })

  it('a leitura nova substitui a velha', () => {
    rememberGitState('/p', repo(3, 1, 2), 1)
    rememberGitState('/p', repo(0, 0, 0), 2)
    expect(readGitSignals('/p')).toEqual({ changed: 0, ahead: 0, behind: 0, at: 2 })
  })

  it('estado que não é repositório (não é git, sem git, erro) apaga a entrada', () => {
    for (const state of [{ kind: 'not-repo' as const }, { kind: 'missing-git' as const }, { kind: 'error' as const, message: 'x' }, null]) {
      rememberGitState('/p', repo(3, 1, 2))
      rememberGitState('/p', state)
      expect(readGitSignals('/p')).toBeNull()
    }
  })

  it('resultado sem estado (busca que falhou sem reler) mantém o que havia', () => {
    rememberGitState('/p', repo(3, 1, 2), 5)
    rememberGitState('/p', undefined)
    expect(readGitSignals('/p')).toEqual({ changed: 3, ahead: 1, behind: 2, at: 5 })
  })

  it('projeto nunca lido pelo PC: nada', () => {
    expect(readGitSignals('/nunca')).toBeNull()
  })
})

type Handler = (event: unknown, arg?: unknown) => unknown
const fakeIpc = (): { handlers: Map<string, Handler>; ipcMain: { handle(c: string, h: Handler): void } } => {
  const handlers = new Map<string, Handler>()
  return { handlers, ipcMain: { handle: (c, h) => void handlers.set(c, h) } }
}

describe('quem alimenta o cache', () => {
  it('a leitura de estado da tela do PC guarda; erro de leitura apaga', async () => {
    const { handlers, ipcMain } = fakeIpc()
    let fail = false
    registerGitIpc({ ipcMain, readState: async () => { if (fail) throw new Error('x'); return repo(2, 0, 1) } })
    await handlers.get(GitChannels.state)!(null, '/p')
    expect(readGitSignals('/p')).toMatchObject({ changed: 2, ahead: 0, behind: 1 })
    fail = true
    await handlers.get(GitChannels.state)!(null, '/p')
    expect(readGitSignals('/p')).toBeNull()
  })

  it('buscar, baixar, enviar, salvar e enviar e a busca automática guardam o estado devolvido', async () => {
    const { handlers, ipcMain } = fakeIpc()
    const ok = (s: GitRepoState): GitNetworkResult => ({ ok: true, state: s })
    const network = {
      fetch: vi.fn(async () => ok(repo(0, 0, 7))), pull: vi.fn(async () => ok(repo(0, 0, 0))),
      push: vi.fn(async () => ok(repo(1, 0, 0))), saveAndPush: vi.fn(async () => ok(repo(0, 0, 0))), info: vi.fn()
    } as unknown as GitNetwork
    const ipc = registerGitNetworkIpc({ ipcMain, network, changed: vi.fn(), paused: () => false })
    await handlers.get(GitNetworkChannels.fetch)!(null, '/a')
    expect(readGitSignals('/a')).toMatchObject({ behind: 7 })
    await handlers.get(GitNetworkChannels.push)!(null, '/a')
    expect(readGitSignals('/a')).toMatchObject({ changed: 1, behind: 0 })
    await handlers.get(GitNetworkChannels.saveAndPush)!(null, { cwd: '/b', files: ['x'], message: 'm' })
    expect(readGitSignals('/b')).toMatchObject({ changed: 0 })
    handlers.get(GitNetworkChannels.watchVisible)!(null, { paths: ['/c'], online: true })
    await vi.waitFor(() => expect(readGitSignals('/c')).toMatchObject({ behind: 7 }))
    ipc.dispose()
  })
})
