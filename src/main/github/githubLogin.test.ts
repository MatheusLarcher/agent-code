// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GithubLoginState } from '../../shared/github'
import type { FetchLike } from './deviceFlow'
import { __resetGithubAuthCache, clearGithubAuth, GITHUB_AUTH_KEY, loadGithubAuth, saveGithubAuth, type AuthStoreDeps } from './githubAuthStore'
import { githubClientId, GithubLogin } from './githubLogin'

const TOKEN = 'gho_SEGREDO_DE_TESTE_123'

/** GitHub simulado: código, respostas do access_token em sequência e /user. */
function fakeGithub(tokenReplies: Array<Record<string, unknown>>, user: Record<string, unknown> = { login: 'mlarcher', id: 4242 }) {
  const calls: Array<{ url: string; body?: string; headers: Record<string, string> }> = []
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers })
    const json = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body })
    if (url.endsWith('/login/device/code')) {
      return json({ device_code: 'DEV123', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    }
    if (url.endsWith('/login/oauth/access_token')) return json(tokenReplies.shift() ?? { error: 'authorization_pending' })
    if (url === 'https://api.github.com/user') return json(user)
    return json({}, false, 404)
  }
  return { fetchFn, calls }
}

function memoryStore(): AuthStoreDeps & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    read: async (k) => data.get(k) ?? null,
    write: async (k, v) => void data.set(k, v),
    codec: {
      available: () => true,
      encrypt: (t) => Buffer.from(`cifrado:${t}`).toString('base64'),
      decrypt: (b) => {
        const t = Buffer.from(b, 'base64').toString()
        if (!t.startsWith('cifrado:')) throw new Error('não decifra')
        return t.slice('cifrado:'.length)
      }
    }
  }
}

function setup(replies: Array<Record<string, unknown>>, opts: { clientId?: string; bridge?: boolean } = {}) {
  const gh = fakeGithub(replies)
  const store = memoryStore()
  const states: GithubLoginState[] = []
  const sleeps: number[] = []
  let clock = 1_000_000
  const login = new GithubLogin({
    clientId: () => opts.clientId ?? 'Iv1.teste',
    fetchFn: gh.fetchFn,
    autoBridge: () => (opts.bridge ? { call: async () => ({}) } : null),
    emit: (s) => states.push(s),
    load: () => loadGithubAuth(store),
    save: (a) => saveGithubAuth(a, store),
    clear: () => clearGithubAuth(store),
    sleep: async (ms) => {
      sleeps.push(ms)
      clock += ms
    },
    now: () => clock,
    auto: vi.fn(async () => ({ ok: false as const, reason: 'timeout' as const }))
  })
  return { login, store, states, sleeps, gh }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
  await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => __resetGithubAuthCache())
afterEach(() => __resetGithubAuthCache())

describe('Conectar GitHub (Device Flow simulado)', () => {
  it('mostra o código, espera (pending), desacelera (slow_down) e termina conectado como <login>', async () => {
    const { login, store, states, sleeps, gh } = setup([
      { error: 'authorization_pending' },
      { error: 'slow_down', interval: 10 },
      { access_token: TOKEN, scope: 'repo', token_type: 'bearer' }
    ])
    const first = await login.start()
    expect(first).toMatchObject({ phase: 'code', userCode: 'WDJB-MJHT', auto: 'manual', fallback: 'no-bridge' })
    await settle()
    expect(states.at(-1)).toEqual({ phase: 'connected', login: 'mlarcher' })
    expect(sleeps).toEqual([5000, 5000, 10000])
    expect(gh.calls[0].body).toContain('scope=repo')
    expect(gh.calls[0].body).not.toContain('secret')
    // Token guardado cifrado, nunca em texto puro; o estado da tela não o carrega.
    const raw = store.data.get(GITHUB_AUTH_KEY) ?? ''
    expect(raw).not.toContain(TOKEN)
    expect(JSON.stringify(states)).not.toContain(TOKEN)
    const status = await login.status()
    expect(status).toEqual({ configured: true, connected: true, login: 'mlarcher', autoAvailable: false })
    expect(JSON.stringify(status)).not.toContain(TOKEN)
  })

  it('código vencido (expired_token) e recusa (access_denied)', async () => {
    const a = setup([{ error: 'expired_token' }])
    await a.login.start()
    await settle()
    expect(a.states.at(-1)).toEqual({ phase: 'expired' })
    __resetGithubAuthCache()
    const b = setup([{ error: 'access_denied' }])
    await b.login.start()
    await settle()
    expect(b.states.at(-1)).toEqual({ phase: 'denied' })
    expect((await b.login.status()).connected).toBe(false)
  })

  it('sem Client ID: "Ainda não configurado", sem falar com o GitHub', async () => {
    const { login, gh } = setup([], { clientId: '' })
    expect(await login.start()).toEqual({ phase: 'not-configured' })
    expect((await login.status()).configured).toBe(false)
    expect(gh.calls).toHaveLength(0)
  })

  it('desconectar apaga o token e volta ao estado inicial', async () => {
    const { login, store, states } = setup([{ access_token: TOKEN }])
    await login.start()
    await settle()
    expect((await login.status()).connected).toBe(true)
    const after = await login.disconnect()
    expect(after.connected).toBe(false)
    expect(states.at(-1)).toEqual({ phase: 'idle' })
    expect(store.data.get(GITHUB_AUTH_KEY)).toBe('')
    __resetGithubAuthCache()
    expect(await loadGithubAuth(store)).toBeNull()
  })

  it('com a ponte do Chrome: começa tentando sozinho e cai no manual com o motivo', async () => {
    const { login, states } = setup([{ error: 'authorization_pending' }, { error: 'authorization_pending' }], { bridge: true })
    expect(await login.start()).toMatchObject({ phase: 'code', auto: 'trying' })
    await settle()
    expect(states.some((s) => s.phase === 'code' && s.auto === 'manual' && s.fallback === 'timeout')).toBe(true)
    login.cancel()
  })

  it('token que não decifra conta como desconectado, sem travar', async () => {
    const store = memoryStore()
    store.data.set(GITHUB_AUTH_KEY, JSON.stringify({ enc: Buffer.from('lixo').toString('base64') }))
    expect(await loadGithubAuth(store)).toBeNull()
  })

  it('Client ID vem da variável quando presente', () => {
    expect(githubClientId({ AGENT_CODE_GITHUB_CLIENT_ID: ' Ov23abc ' })).toBe('Ov23abc')
  })

  it('sem variável usa o app "Agent Code" registrado no GitHub', () => {
    expect(githubClientId({})).toBe('Ov23liVHKAxj1HaislLd')
  })
})
