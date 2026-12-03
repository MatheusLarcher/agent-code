// @vitest-environment node
// O que a sessão REAL entrega ao SDK em cada sistema (plataforma injetada): o
// controle de janelas (servidor e dica do sistema) só onde ele existe, e o
// app_rodar_como_admin falando de PowerShell/UAC no Windows, de bash/senha no
// Linux, e ausente no Mac (lá não há elevação).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { BrowserController } from './browserController'

const plataformaState = vi.hoisted(() => ({ platform: 'win32', desktop: undefined as string | undefined }))
vi.mock('./platform', async () => {
  const actual = await vi.importActual<typeof import('./platform')>('./platform')
  return { ...actual, plataforma: () => actual.capacidadesDoSistema(plataformaState.platform, plataformaState.desktop) }
})
const cacheState = vi.hoisted(() => ({ dir: '', memoriesDir: '', skillsDir: '', localDir: '' }))
vi.mock('./config', () => ({
  loadConfig: () => ({
    windowsControlEnabled: true,
    chromeControlEnabled: false,
    memorySelector: 'typesafe',
    ollama: { enabled: false, apiKey: '' },
    deepseek: { enabled: false, apiKey: '' },
    board: { requirePlan: true }
  })
}))
vi.mock('./store', () => ({ getCacheInfo: () => ({ ...cacheState }) }))
vi.mock('./codexAuth', () => ({ isCodexConnected: () => true }))
vi.mock('./codexProxy', () => ({
  ensureCodexProxyRunning: vi.fn(async () => ({ baseUrl: 'http://127.0.0.1:43210', secret: 'segredo-local-de-teste' })),
  FAST_MODE_TOKEN_SUFFIX: '+fast'
}))
vi.mock('./persistence/lifecycle', () => ({
  storageLifecycle: { repository: () => ({ countConversationsByProject: async () => [] }) }
}))
vi.mock('./projectOutline', () => ({ buildProjectOutline: async () => '' }))
vi.mock('./typesafe', () => ({
  typeSafeMemorySelectionActive: async () => false,
  selectMemoriesWithTypeSafe: async () => null
}))
vi.mock('./memory/memoryRuntime', () => ({
  memoryService: () => ({}),
  secretSink: () => null,
  secretVaultEnabled: () => false,
  readSecret: async () => null,
  readSecretsForPrompt: async () => []
}))
vi.mock('./tasks/taskRuntime', () => ({ taskLedger: () => ({}) }))

const queryMock = vi.hoisted(() => vi.fn())
vi.mock('@anthropic-ai/claude-agent-sdk', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@anthropic-ai/claude-agent-sdk')
  return {
    ...actual,
    query: (args: { options: unknown }) => {
      queryMock(args)
      return Object.assign((async function* () {})(), { setMcpServers: async () => ({ added: [], removed: [], errors: {} }), close: () => undefined, interrupt: async () => undefined })
    }
  }
})

import { AgentSession } from './agentSession'
import { LINUX_CONTROL_HINT, WINDOWS_CONTROL_HINT } from './windowsControl/tools'

let root = ''
let previousConfigDir: string | undefined
const sessions: AgentSession[] = []

async function optionsEm(platform: string, desktop?: string): Promise<Record<string, unknown>> {
  plataformaState.platform = platform
  plataformaState.desktop = desktop
  const s = new AgentSession({ convId: 'c1', cwd: path.join(root, 'projeto'), model: 'claude-opus-5-5' }, {} as BrowserController, vi.fn(), vi.fn(), vi.fn())
  sessions.push(s)
  await s.start()
  return (queryMock.mock.calls.at(-1)![0] as { options: Record<string, unknown> }).options
}
const appendOf = (options: Record<string, unknown>): string => (options.systemPrompt as { append?: string }).append ?? ''
const adminDe = (options: Record<string, unknown>): { description?: string } | undefined =>
  ((options.mcpServers as Record<string, { instance?: { _registeredTools?: Record<string, { description?: string }> } }>).app.instance?._registeredTools ?? {}).app_rodar_como_admin

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'agent-plataforma-'))
  const home = path.join(root, 'home')
  await mkdir(home, { recursive: true })
  await writeFile(path.join(home, 'settings.json'), '{}', 'utf8')
  previousConfigDir = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = home
  cacheState.dir = path.join(root, 'cache')
  cacheState.memoriesDir = path.join(root, 'cache', 'memories')
  cacheState.skillsDir = path.join(root, 'cache', 'skills')
  cacheState.localDir = path.join(root, 'local')
  await mkdir(cacheState.localDir, { recursive: true })
})
afterAll(async () => {
  if (previousConfigDir === undefined) delete process.env['CLAUDE_CONFIG_DIR']
  else process.env['CLAUDE_CONFIG_DIR'] = previousConfigDir
  await rm(root, { recursive: true, force: true })
})
beforeEach(() => queryMock.mockClear())
afterEach(() => {
  for (const s of sessions.splice(0)) s.dispose()
})

describe('AgentSession — o que entra em cada sistema', () => {
  it('Windows: servidor windows, dica do controle do Windows e admin por PowerShell/UAC (como antes)', async () => {
    const options = await optionsEm('win32')
    expect(options.mcpServers as Record<string, unknown>).toHaveProperty('windows')
    expect(appendOf(options)).toContain(WINDOWS_CONTROL_HINT)
    expect(adminDe(options)?.description).toMatch(/PowerShell/)
  })

  it('Linux com KDE: servidor windows e a dica do Linux (sem a do Windows)', async () => {
    const options = await optionsEm('linux', 'KDE')
    expect(options.mcpServers as Record<string, unknown>).toHaveProperty('windows')
    expect(appendOf(options)).toContain(LINUX_CONTROL_HINT)
    expect(appendOf(options)).not.toContain(WINDOWS_CONTROL_HINT)
  })

  it('Linux sem KDE: sem servidor windows, sem a dica; admin fala de bash e senha do sistema', async () => {
    const options = await optionsEm('linux', 'GNOME')
    expect(options.mcpServers as Record<string, unknown>).not.toHaveProperty('windows')
    expect(appendOf(options)).not.toContain(WINDOWS_CONTROL_HINT)
    expect(appendOf(options)).not.toContain(LINUX_CONTROL_HINT)
    expect(appendOf(options)).not.toContain('Controle de aplicativos do Windows')
    const admin = adminDe(options)
    expect(admin?.description).toMatch(/bash/)
    expect(admin?.description).not.toMatch(/PowerShell|UAC/)
  })

  it('Mac: sem servidor windows, sem dica e sem app_rodar_como_admin (lá não há elevação)', async () => {
    const options = await optionsEm('darwin')
    expect(options.mcpServers as Record<string, unknown>).not.toHaveProperty('windows')
    expect(appendOf(options)).not.toContain(WINDOWS_CONTROL_HINT)
    expect(adminDe(options)).toBeUndefined()
  })
})
