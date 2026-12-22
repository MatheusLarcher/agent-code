// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountDir, accountsRoot } from './accountDirs'
import { CLAUDE_ACCOUNTS_KV_KEY, createAccountRegistry } from './registry'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'relogin-default-'))
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(root, 'machine'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it('renova a conta padrão na pasta herdada e relê o status em cache', async () => {
  let loggedIn = false
  const machine = join(root, 'machine')
  const registry = createAccountRegistry({
    localDir: () => root,
    readKv: async () => null,
    writeKv: async () => undefined,
    authStatus: async () => ({ loggedIn, authMethod: loggedIn ? 'claude.ai' : 'none', email: 'eu@example.com' }),
    login: async (dir) => {
      // A conta padrão deve herdar o ambiente, sem mudar onde .claude.json fica.
      if (dir !== undefined) return false
      mkdirSync(machine)
      writeFileSync(join(machine, '.credentials.json'), JSON.stringify({
        claudeAiOauth: { accessToken: 'test-only', expiresAt: Date.now() + 3600_000 }
      }))
      loggedIn = true
      return true
    },
    loginBusy: () => false
  })
  expect((await registry.list())[0].status).toBe('logged-out')
  expect(await registry.relogin('default')).toEqual({ ok: true })
  expect((await registry.list())[0]).toMatchObject({ status: 'connected', email: 'eu@example.com' })
  registry.dispose()
})

describe('renovar uma conta extra que ainda tem login', () => {
  const DAY = 86_400_000
  const oldEnd = Date.now() + 2 * DAY
  const newEnd = Date.now() + 30 * DAY

  function writeLogin(dir: string, email: string, token: string, end: number): void {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '.credentials.json'), JSON.stringify({
      claudeAiOauth: { accessToken: token, refreshToken: 'test-only', expiresAt: Date.now() + 3600_000, refreshTokenExpiresAt: end }
    }))
    writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email } }))
  }

  /** O navegador entra com `browser` (null = cancelado). */
  function world(browser: string | null) {
    const dir = accountDir(root, 'conta2')
    writeLogin(dir, 'dois@x.com', 'token-antigo', oldEnd)
    const seen: Array<{ dir?: string; email?: string | null }> = []
    const onLogin = vi.fn()
    const registry = createAccountRegistry({
      localDir: () => root,
      readKv: async (key) => key === CLAUDE_ACCOUNTS_KV_KEY
        ? JSON.stringify({ accounts: [{ id: 'default', email: 'eu@x.com' }, { id: 'conta2', email: 'dois@x.com' }], autoSwitch: true })
        : null,
      writeKv: async () => undefined,
      authStatus: async (d) => ({ loggedIn: true, authMethod: 'claude.ai', email: d === dir ? 'dois@x.com' : d ? browser ?? undefined : 'eu@x.com' }),
      login: async (d, email) => {
        seen.push({ dir: d, email })
        if (!d || !browser) return false
        writeLogin(d, browser, 'token-novo', newEnd)
        return true
      },
      loginBusy: () => false,
      onLogin
    })
    const token = (): string => JSON.parse(readFileSync(join(dir, '.credentials.json'), 'utf8')).claudeAiOauth.accessToken
    const end = async (): Promise<unknown> => (await registry.list()).find((a) => a.id === 'conta2')?.loginEndsAt
    return { registry, dir, seen, onLogin, token, end }
  }

  it('mesma conta: troca o login, a data de fim avança e a pasta temporária some', async () => {
    const w = world('dois@x.com')
    expect(await w.end()).toBe(oldEnd)
    expect(await w.registry.relogin('conta2')).toEqual({ ok: true })
    expect(w.seen).toHaveLength(1)
    expect(w.seen[0].email).toBe('dois@x.com')
    expect(w.seen[0].dir).not.toBe(w.dir)
    expect(w.token()).toBe('token-novo')
    expect(await w.end()).toBe(newEnd)
    expect(w.onLogin).toHaveBeenCalledWith('conta2')
    expect(readdirSync(accountsRoot(root))).toEqual(['conta2'])
    w.registry.dispose()
  })

  it('outra conta no navegador: avisa quem entrou e mantém o login que valia', async () => {
    const w = world('outra@x.com')
    expect(await w.registry.relogin('conta2')).toEqual({ ok: false, reason: 'wrong-account', expected: 'dois@x.com', got: 'outra@x.com' })
    expect(w.token()).toBe('token-antigo')
    expect(w.onLogin).not.toHaveBeenCalled()
    expect(readdirSync(accountsRoot(root))).toEqual(['conta2'])
    w.registry.dispose()
  })

  it('login cancelado: o que valia continua, e dá para tentar de novo', async () => {
    const w = world(null)
    expect(await w.registry.relogin('conta2')).toEqual({ ok: false, reason: 'failed' })
    expect(w.token()).toBe('token-antigo')
    expect(await w.registry.relogin('conta2')).toEqual({ ok: false, reason: 'failed' })
    w.registry.dispose()
  })

  it('segundo clique com o login aberto não abre outro', async () => {
    const w = world('dois@x.com')
    const first = w.registry.relogin('conta2')
    expect(await w.registry.relogin('conta2')).toEqual({ ok: false, reason: 'busy' })
    expect(await first).toEqual({ ok: true })
    expect(w.seen).toHaveLength(1)
    w.registry.dispose()
  })
})
