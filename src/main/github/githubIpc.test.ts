// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { GithubChannels } from '../../shared/github'
import { GithubLogin } from './githubLogin'
import { registerGithubIpc } from './githubIpc'
function setup() {
  const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>()
  const login = new GithubLogin({ clientId: () => '', fetchFn: vi.fn(), autoBridge: () => null, emit: vi.fn(), load: async () => null })
  const calls = {
    start: vi.spyOn(login, 'start'), cancel: vi.spyOn(login, 'cancel'), status: vi.spyOn(login, 'status'),
    current: vi.spyOn(login, 'current'), disconnect: vi.spyOn(login, 'disconnect')
  }
  registerGithubIpc({ ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler) } }, login })
  return { handlers, calls }
}
describe('IPC GitHub', () => {
  it('valida aridade de todos os pedidos sem chamar a operação', async () => {
    const { handlers, calls } = setup()
    for (const handler of handlers.values()) await handler({}, { token: 'untrusted' })
    for (const call of Object.values(calls)) expect(call).not.toHaveBeenCalled()
  })
  it('começa e cancela sem argumentos', async () => {
    const { handlers, calls } = setup()
    expect(await handlers.get(GithubChannels.loginStart)!({})).toEqual({ phase: 'not-configured' })
    await handlers.get(GithubChannels.loginCancel)!({})
    expect(calls.start).toHaveBeenCalledOnce()
    expect(calls.cancel).toHaveBeenCalledOnce()
  })
  it('não propaga erro sensível da operação', async () => {
    const { handlers, calls } = setup()
    calls.start.mockRejectedValue(new Error('gho_secret'))
    const result = await handlers.get(GithubChannels.loginStart)!({})
    expect(result).toMatchObject({ phase: 'error' })
    expect(JSON.stringify(result)).not.toContain('gho_secret')
  })
})
