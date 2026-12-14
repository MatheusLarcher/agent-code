// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeAuthStatus } from '../auth'
import { CLAUDE_ACCOUNTS_KV_KEY, createAccountRegistry, DEFAULT_ACCOUNT_ID } from './registry'
import { createSessionSwitchDeps } from './sessionSwitch'

/**
 * Só as contas marcadas são usadas, e a conta padrão que virou cópia de outra
 * (o login do Claude Code da máquina trocou para o mesmo e-mail) sai da escolha.
 */

let root: string
let machine: string
const local = (): string => join(root, 'agent-code-local')

function loginIn(dir: string, email: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 } }))
  writeFileSync(join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email } }))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contas-usaveis-'))
  machine = join(root, 'maquina')
  vi.stubEnv('CLAUDE_CONFIG_DIR', machine)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function registryWith(machineEmail: string) {
  loginIn(machine, machineEmail)
  loginIn(join(local(), 'claude-accounts', 'negocios1'), 'negocios@x.dev')
  loginIn(join(local(), 'claude-accounts', 'tecno1'), 'tecno@x.dev')
  const kv = new Map([[CLAUDE_ACCOUNTS_KV_KEY, JSON.stringify({
    accounts: [
      { id: DEFAULT_ACCOUNT_ID, label: 'Erick', email: 'erick@x.dev' },
      { id: 'negocios1', label: 'Negócios', email: 'negocios@x.dev' },
      { id: 'tecno1', label: 'Tecnologia', email: 'tecno@x.dev' }
    ],
    autoSwitch: true
  })]])
  return createAccountRegistry({
    localDir: local,
    readKv: async (key) => kv.get(key) ?? null,
    writeKv: async (key, value) => void kv.set(key, value),
    authStatus: async (): Promise<ClaudeAuthStatus> => ({ loggedIn: true, authMethod: 'claude.ai' }),
    login: async () => false,
    loginBusy: () => false
  })
}

const ids = async (registry: ReturnType<typeof registryWith>): Promise<string[]> => (await registry.candidates()).map((a) => a.id)

describe('contas que o app pode usar', () => {
  it('desmarcada sai das candidatas, da troca manual e da lista; a última não desmarca', async () => {
    const registry = registryWith('erick@x.dev')
    expect(await registry.setEnabled(DEFAULT_ACCOUNT_ID, false)).toBe(true)
    expect(await ids(registry)).toEqual(['negocios1', 'tecno1'])
    expect(await registry.isUsable(DEFAULT_ACCOUNT_ID)).toBe(false)
    expect((await registry.list()).find((a) => a.id === DEFAULT_ACCOUNT_ID)?.enabled).toBe(false)
    expect(await registry.setEnabled('negocios1', false)).toBe(true)
    expect(await registry.setEnabled('tecno1', false)).toBe(false)
    expect(await ids(registry)).toEqual(['tecno1'])
  })

  it('conta padrão logada com o mesmo e-mail de outra: a de baixo vira repetida e não é usada', async () => {
    const registry = registryWith('negocios@x.dev')
    const list = await registry.list()
    expect(list.find((a) => a.id === DEFAULT_ACCOUNT_ID)?.email).toBe('negocios@x.dev')
    expect(list.find((a) => a.id === 'negocios1')?.sameLoginAs).toBe('Erick')
    expect(await ids(registry)).toEqual([DEFAULT_ACCOUNT_ID, 'tecno1'])
  })

  it('fim de turno numa conta desmarcada troca mesmo com pouco consumo', async () => {
    const registry = registryWith('erick@x.dev')
    await registry.setEnabled('tecno1', false)
    const deps = createSessionSwitchDeps({
      candidates: () => registry.candidates(),
      readUsage: async (list) => list.map((accountId) => ({ accountId, reading: { at: Date.now(), windows: { seven_day: { utilization: accountId === DEFAULT_ACCOUNT_ID ? 50 : 10, resetsAt: null } } }, fresh: true })),
      multiple: () => true,
      autoEnabled: () => false,
      label: (id) => registry.labelOf(id),
      changed: () => undefined
    })
    expect(await deps.turnEndTarget('tecno1', 'claude-opus-5-5')).toMatchObject({ to: 'negocios1', blocked: true })
    expect(await deps.turnEndTarget('negocios1', 'claude-opus-5-5')).toBeNull()
  })
})
