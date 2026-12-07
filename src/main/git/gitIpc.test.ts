// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { GitChannels } from '../../shared/git'
import { registerGitIpc, type GitIpcListener } from './gitIpc'
import { installGit, LINUX_INSTALL_SCRIPT, WINGET_ARGS } from './gitInstall'

function fakeIpc(): { handle: (c: string, l: GitIpcListener) => void; call: (c: string, ...a: unknown[]) => Promise<unknown> } {
  const map = new Map<string, GitIpcListener>()
  return {
    handle: (c, l) => void map.set(c, l),
    call: async (c, ...a) => map.get(c)!({}, ...a)
  }
}

describe('registerGitIpc', () => {
  it('valida o caminho antes de ler o estado', async () => {
    const ipc = fakeIpc()
    const readState = vi.fn(async () => ({ kind: 'not-repo' as const }))
    registerGitIpc({ ipcMain: ipc, readState })
    for (const bad of [undefined, 42, '', 'relativo/pasta', '/a\0b', 'x'.repeat(5000)]) {
      expect(await ipc.call(GitChannels.state, bad)).toEqual({ kind: 'not-repo' })
    }
    expect(readState).not.toHaveBeenCalled()
    await ipc.call(GitChannels.state, '/tmp')
    expect(readState).toHaveBeenCalledWith('/tmp')
  })

  it('falha ao ler não atravessa o IPC', async () => {
    const ipc = fakeIpc()
    registerGitIpc({ ipcMain: ipc, readState: async () => { throw new Error('boom') } })
    expect(await ipc.call(GitChannels.state, '/tmp')).toMatchObject({ kind: 'error' })
  })
})

describe('installGit', () => {
  const okExec = vi.fn(async () => ({ code: 0, stderr: '', timedOut: false }))

  it('Windows: winget com o id do Git e procura o git fora do PATH', async () => {
    const find = vi.fn(() => 'C:\\Program Files\\Git\\cmd\\git.exe')
    const r = await installGit({ platform: 'win32', exec: okExec, runAsAdmin: vi.fn(), findOutsidePath: find })
    expect(r.ok).toBe(true)
    expect(okExec).toHaveBeenCalledWith('winget', WINGET_ARGS, expect.any(Number))
    expect(WINGET_ARGS.slice(0, 6)).toEqual(['install', '--id', 'Git.Git', '-e', '--source', 'winget'])
    expect(find).toHaveBeenCalled()
  })

  it('Windows: winget falhou e nada instalado', async () => {
    const exec = vi.fn(async () => ({ code: 1, stderr: 'erro', timedOut: false }))
    const r = await installGit({ platform: 'win32', exec, runAsAdmin: vi.fn(), findOutsidePath: () => null })
    expect(r.ok).toBe(false)
  })

  it('Linux: pelo caminho de administrador do app', async () => {
    const runAsAdmin = vi.fn(async () => ({ ok: true, text: '' }))
    const r = await installGit({ platform: 'linux', exec: okExec, runAsAdmin, findOutsidePath: () => null })
    expect(r.ok).toBe(true)
    expect(runAsAdmin).toHaveBeenCalledWith(expect.objectContaining({ script: LINUX_INSTALL_SCRIPT }))
  })

  it('nunca lança', async () => {
    const r = await installGit({ platform: 'linux', exec: okExec, runAsAdmin: async () => { throw new Error('x') }, findOutsidePath: () => null })
    expect(r.ok).toBe(false)
  })
})
