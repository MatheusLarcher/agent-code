// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GithubLogin } from './githubLogin'
import type { FetchLike } from './deviceFlow'
import { __resetGithubAuthCache, clearGithubAuth, loadGithubAuth, saveGithubAuth, type AuthStoreDeps } from './githubAuthStore'

const auth = { token: 'gho_test_secret', login: 'ana', id: 42 }
function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve() }
function store(): AuthStoreDeps {
  let raw: string | null = null
  return {
    read: async () => raw, write: async (_k, value) => { raw = value },
    codec: { available: () => true, encrypt: (text) => Buffer.from(text).toString('base64'), decrypt: (text) => Buffer.from(text, 'base64').toString() }
  }
}
function session(options: { userGate?: Promise<unknown>; save?: (a: typeof auth) => Promise<void>; clear?: () => Promise<void> } = {}) {
  let saved: typeof auth | null = null
  const response = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
  const fetchFn: FetchLike = async (url) => {
    if (url.endsWith('/device/code')) return response({ device_code: 'device', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    if (url.endsWith('/access_token')) return response({ access_token: auth.token })
    await options.userGate
    return response(auth)
  }
  const save = vi.fn(async (a: typeof auth) => { await options.save?.(a); saved = a })
  const clear = vi.fn(async () => { await options.clear?.(); saved = null })
  const login = new GithubLogin({
    clientId: () => 'test', fetchFn, autoBridge: () => null, emit: vi.fn(),
    load: async () => saved, save, clear, sleep: async () => undefined
  })
  return { login, save, clear, saved: () => saved }
}
beforeEach(__resetGithubAuthCache)

describe('cancelamento e concorrência do GitHub', () => {
  it.each(['cancel', 'disconnect'] as const)('%s durante /user não persiste resposta tardia', async (method) => {
    const gate = deferred<unknown>()
    const s = session({ userGate: gate.promise })
    await s.login.start()
    await settle()
    await s.login[method]()
    gate.resolve(null)
    await settle()
    expect(s.save).not.toHaveBeenCalled()
    expect(s.login.current()).toEqual({ phase: 'idle' })
    expect(s.saved()).toBeNull()
  })
  it.each(['cancel', 'disconnect'] as const)('%s durante save limpa a gravação tardia', async (method) => {
    const gate = deferred<void>()
    const s = session({ save: () => gate.promise })
    await s.login.start()
    await settle()
    expect(s.save).toHaveBeenCalledOnce()
    const canceled = s.login[method]()
    gate.resolve()
    await canceled
    await settle()
    expect(s.saved()).toBeNull()
    expect(s.login.current()).toEqual({ phase: 'idle' })
    expect(s.clear).toHaveBeenCalled()
  })
  it('reiniciar durante save não apaga o token da nova tentativa', async () => {
    const gate = deferred<void>()
    let calls = 0
    const s = session({ save: async () => { if (++calls === 1) await gate.promise } })
    await s.login.start()
    await settle()
    await s.login.start()
    await settle()
    gate.resolve()
    await settle()
    expect(s.save).toHaveBeenCalledTimes(2)
    expect(s.saved()).toEqual(auth)
    expect(s.login.current()).toEqual({ phase: 'connected', login: auth.login })
  })
  it('cancelar durante save com falha na limpeza mostra erro sem expor token', async () => {
    const gate = deferred<void>()
    const s = session({ save: () => gate.promise, clear: async () => { throw new Error(auth.token) } })
    await s.login.start()
    await settle()
    s.login.cancel()
    gate.resolve()
    await settle()
    expect(s.login.current()).toMatchObject({ phase: 'error' })
    expect(JSON.stringify(s.login.current())).not.toContain(auth.token)
  })
  it('erro ao desconectar é visível e não leva detalhe sensível ao estado', async () => {
    const s = session({ clear: async () => { throw new Error(auth.token) } })
    await s.login.start()
    await settle()
    const status = await s.login.disconnect()
    expect(status.connected).toBe(true)
    expect(s.login.current()).toMatchObject({ phase: 'error' })
    expect(JSON.stringify(s.login.current())).not.toContain(auth.token)
  })
})

describe('cofre cifrado e cache', () => {
  it.each([true, false])('disconnect com falha de escrita preserva a conta real (cache aquecido: %s)', async (warmCache) => {
    const deps = store()
    await saveGithubAuth(auth, deps)
    if (!warmCache) __resetGithubAuthCache()
    const write = deps.write
    let failClear = true
    deps.write = async (key, value) => {
      if (failClear && value === '') throw new Error(auth.token)
      await write(key, value)
    }
    const login = new GithubLogin({
      clientId: () => 'test', fetchFn: vi.fn(), autoBridge: () => null, emit: vi.fn(),
      load: () => loadGithubAuth(deps), save: (a) => saveGithubAuth(a, deps), clear: () => clearGithubAuth(deps)
    })
    const result = await login.disconnect()
    expect(result).toMatchObject({ connected: true, login: auth.login })
    expect(login.current()).toMatchObject({ phase: 'error' })
    expect(JSON.stringify({ result, state: login.current() })).not.toContain(auth.token)
    expect(await loadGithubAuth(deps)).toEqual(auth)
    __resetGithubAuthCache()
    expect(await loadGithubAuth(deps)).toEqual(auth)

    // Repetir com a escrita recuperada deve apagar de fato, inclusive após reinício.
    failClear = false
    expect(await login.disconnect()).toMatchObject({ connected: false })
    expect(login.current()).toEqual({ phase: 'idle' })
    __resetGithubAuthCache()
    expect(await loadGithubAuth(deps)).toBeNull()
  })
  it('sem cifra disponível não grava, nem lê token do cache', async () => {
    const deps = store()
    await saveGithubAuth(auth, deps)
    deps.codec.available = () => false
    deps.write = vi.fn()
    expect(await loadGithubAuth(deps)).toBeNull()
    await expect(saveGithubAuth(auth, deps)).rejects.toThrow('proteção')
    expect(deps.write).not.toHaveBeenCalled()
  })
  it('falha transitória de leitura não fica em cache', async () => {
    const deps = store()
    await saveGithubAuth(auth, deps)
    __resetGithubAuthCache()
    const read = deps.read
    deps.read = vi.fn().mockRejectedValueOnce(new Error(auth.token)).mockImplementation(read)
    expect(await loadGithubAuth(deps)).toBeNull()
    expect(await loadGithubAuth(deps)).toEqual(auth)
  })
  it('leitura pendente não repõe o token depois da limpeza', async () => {
    const deps = store()
    await saveGithubAuth(auth, deps)
    const raw = await deps.read('key')
    __resetGithubAuthCache()
    const gate = deferred<string | null>()
    deps.read = () => gate.promise
    const reading = loadGithubAuth(deps)
    const clearing = clearGithubAuth(deps)
    gate.resolve(raw)
    await reading
    await clearing
    expect(await loadGithubAuth(deps)).toBeNull()
  })
  it('gravação e limpeza concorrentes preservam a ordem', async () => {
    const deps = store()
    const gate = deferred<void>()
    const write = deps.write
    deps.write = async (k, v) => { if (v) await gate.promise; await write(k, v) }
    const saving = saveGithubAuth(auth, deps)
    const clearing = clearGithubAuth(deps)
    gate.resolve()
    await saving
    await clearing
    expect(await loadGithubAuth(deps)).toBeNull()
    __resetGithubAuthCache()
    expect(await loadGithubAuth(deps)).toBeNull()
  })
  it('erros de cifra e escrita não carregam token para o chamador', async () => {
    const deps = store()
    deps.codec.encrypt = () => { throw new Error(auth.token) }
    await expect(saveGithubAuth(auth, deps)).rejects.not.toThrow(auth.token)
    deps.write = async () => { throw new Error(auth.token) }
    await expect(clearGithubAuth(deps)).rejects.not.toThrow(auth.token)
  })
})
