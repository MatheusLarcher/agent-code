// @vitest-environment node
// Ponte 2Dev na sessão REAL (`query` é dublê): servidor `2dev` + dica quando o
// ponte.json é válido, e o gate de permissão (ponte2dev/gate.ts) ligado ao
// canUseTool e ao PreToolUse — inclusive com "Permitir tudo" ligado.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { BrowserController } from './browserController'

const cacheState = vi.hoisted(() => ({ dir: '', memoriesDir: '', skillsDir: '', localDir: '' }))
vi.mock('./config', () => ({
  loadConfig: () => ({
    windowsControlEnabled: false,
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
// A busca de memórias (grafo, MiniSearch) não entra neste teste; esses pacotes
// podem faltar no node_modules (estão no package.json, nem sempre instalados).
vi.mock('minisearch', () => ({ default: class {} }))
vi.mock('graphology', () => ({ default: class {} }))
vi.mock('graphology-communities-louvain', () => ({ default: () => ({}) }))

const queryMock = vi.hoisted(() => vi.fn())
vi.mock('@anthropic-ai/claude-agent-sdk', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@anthropic-ai/claude-agent-sdk')
  return {
    ...actual,
    query: (args: { options: unknown }) => {
      queryMock(args)
      return Object.assign((async function* () { await new Promise(() => {}) })(), {
        setMcpServers: async () => ({ added: [], removed: [], errors: {} }),
        close: () => undefined,
        interrupt: async () => undefined
      })
    }
  }
})

import { AgentSession } from './agentSession'
import { MSG_RECUSOU, MSG_SEM_CONEXAO } from './ponte2dev/gate'
import { PONTE_2DEV_HINT } from './ponte2dev/ponteArquivo'

const TOKEN = 'tok_ABCdef0123456789-_xyz'
const BASE = 'http://127.0.0.1:47321/ponte'
const ENTRADA = { cofre: 'Banco', motivo: 'deploy' }

type CanUse = (n: string, i: Record<string, unknown>, o: { signal: AbortSignal; toolUseID: string }) => Promise<{ behavior: string; updatedInput?: unknown; message?: string }>
type Hook = (input: Record<string, unknown>, id: string, o: { signal: AbortSignal }) => Promise<Record<string, unknown>>

let root = ''
let arquivo = ''
let previousConfigDir: string | undefined
let previousPonte: string | undefined
const sessions: AgentSession[] = []
const fetchMock = vi.fn<(url: string | URL | Request, init?: RequestInit) => Promise<Response>>()

const resposta = (corpo: unknown, status = 200): Response =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const sinal = (): { signal: AbortSignal; toolUseID: string } => ({ signal: new AbortController().signal, toolUseID: 'tu-1' })

async function subir(extra: Record<string, unknown> = {}) {
  queryMock.mockClear()
  const ask = vi.fn()
  const s = new AgentSession({ convId: 'c1', cwd: path.join(root, 'projeto'), model: 'claude-opus-5-5', ...extra }, {} as BrowserController, vi.fn(), ask, vi.fn())
  sessions.push(s)
  await s.start()
  const options = (queryMock.mock.calls[0]![0] as { options: Record<string, unknown> }).options
  return { s, ask, options, canUse: options['canUseTool'] as CanUse }
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'agent-ponte2dev-'))
  const home = path.join(root, 'home')
  await mkdir(home, { recursive: true })
  await writeFile(path.join(home, 'settings.json'), '{}', 'utf8')
  previousConfigDir = process.env['CLAUDE_CONFIG_DIR']
  process.env['CLAUDE_CONFIG_DIR'] = home
  previousPonte = process.env['PONTE_2DEV_ARQUIVO']
  arquivo = path.join(root, 'ponte.json')
  process.env['PONTE_2DEV_ARQUIVO'] = arquivo
  cacheState.dir = path.join(root, 'cache')
  cacheState.memoriesDir = path.join(root, 'cache', 'memories')
  cacheState.skillsDir = path.join(root, 'cache', 'skills')
  cacheState.localDir = path.join(root, 'local')
  await mkdir(cacheState.localDir, { recursive: true })
})
afterAll(async () => {
  if (previousConfigDir === undefined) delete process.env['CLAUDE_CONFIG_DIR']
  else process.env['CLAUDE_CONFIG_DIR'] = previousConfigDir
  if (previousPonte === undefined) delete process.env['PONTE_2DEV_ARQUIVO']
  else process.env['PONTE_2DEV_ARQUIVO'] = previousPonte
  await rm(root, { recursive: true, force: true })
})
beforeEach(async () => {
  await writeFile(arquivo, JSON.stringify({ versao: 1, porta: 47321, token: TOKEN, pid: process.pid, iniciadoEm: '2026-12-02T10:00:00Z' }))
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(async () => {
  for (const s of sessions.splice(0)) s.dispose()
  vi.unstubAllGlobals()
  await rm(arquivo, { force: true })
})

describe('AgentSession — servidor 2dev', () => {
  it('ponte.json válido: servidor HTTP com Bearer e X-Conversa, e a dica no prompt', async () => {
    const { options } = await subir()
    expect((options['mcpServers'] as Record<string, unknown>)['2dev']).toEqual({
      type: 'http',
      url: BASE,
      headers: { Authorization: `Bearer ${TOKEN}`, 'X-Conversa': 'c1' }
    })
    expect((options['systemPrompt'] as { append?: string }).append).toContain(PONTE_2DEV_HINT)
  })

  it('sem ponte.json: nem servidor nem dica; a ferramenta é negada sem rede', async () => {
    await rm(arquivo, { force: true })
    const { options, canUse } = await subir()
    expect(options['mcpServers'] as Record<string, unknown>).not.toHaveProperty('2dev')
    expect((options['systemPrompt'] as { append?: string }).append ?? '').not.toContain(PONTE_2DEV_HINT)
    expect((await canUse('mcp__2dev__pedidos_listar', ENTRADA, sinal())).behavior).toBe('deny')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('Agent Manager (planejamento): sem o servidor 2dev', async () => {
    const { options } = await subir({ planning: { slug: 'plano-x' } })
    expect(options['mcpServers'] as Record<string, unknown>).not.toHaveProperty('2dev')
  })
})

describe('AgentSession — gate do 2Dev', () => {
  it('PreToolUse devolve ask para mcp__2dev__*', async () => {
    const { options } = await subir()
    const hook = (options['hooks'] as { PreToolUse: Array<{ hooks: Hook[] }> }).PreToolUse[0]!.hooks[0]!
    const out = await hook(
      { hook_event_name: 'PreToolUse', tool_name: 'mcp__2dev__cofre_gestao_apagar', tool_input: ENTRADA, tool_use_id: 'tu-1', session_id: 's', transcript_path: '', cwd: root },
      'tu-1',
      { signal: new AbortController().signal }
    )
    expect(out).toMatchObject({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } })
  })

  it('permitir → libera sem cartão, com a entrada original', async () => {
    fetchMock.mockResolvedValueOnce(resposta({ tipo: 'permitir' }))
    const { ask, canUse } = await subir()
    expect(await canUse('mcp__2dev__pedidos_listar', ENTRADA, sinal())).toEqual({ behavior: 'allow', updatedInput: ENTRADA })
    expect(ask).not.toHaveBeenCalled()
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/preparar`)
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ ferramenta: 'pedidos_listar', entrada: ENTRADA, conversa: 'c1' })
  })

  it('negar → nega com a mensagem do 2Dev, mesmo com "Permitir tudo"', async () => {
    fetchMock.mockResolvedValueOnce(resposta({ tipo: 'negar', mensagem: 'Entre no 2Dev primeiro.' }))
    const { s, canUse } = await subir()
    s.setBypass(true)
    expect(await canUse('mcp__2dev__pedidos_listar', ENTRADA, sinal())).toEqual({ behavior: 'deny', message: 'Entre no 2Dev primeiro.' })
  })

  it('perguntar com "Permitir tudo": cartão com o exibir, o bypass não resolve; allow → /aprovar e entrada ORIGINAL', async () => {
    fetchMock
      .mockResolvedValueOnce(resposta({ tipo: 'perguntar', classe: 'segurar', chave: 'k1', exibir: { Cofre: 'Banco' } }))
      .mockResolvedValueOnce(resposta({ ok: true }))
    const { s, ask, canUse } = await subir()
    s.setBypass(true)
    let resolvido = false
    const pendente = canUse('mcp__2dev__cofre_gestao_apagar', ENTRADA, sinal()).then((r) => { resolvido = true; return r })
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    const pedido = ask.mock.calls[0]![0] as { id: string; toolName: string; input: Record<string, unknown> }
    expect(pedido.toolName).toBe('mcp__2dev__cofre_gestao_apagar')
    expect(pedido.input).toEqual({ Ação: 'cofre_gestao_apagar', Cofre: 'Banco', __confirmacao: 'segurar' })
    s.setBypass(true) // o "Permitir tudo" religado não libera o cartão do 2Dev
    await flush()
    expect(resolvido).toBe(false)
    s.resolvePermission({ id: pedido.id, behavior: 'allow' })
    expect(await pendente).toEqual({ behavior: 'allow', updatedInput: ENTRADA })
    expect(String(fetchMock.mock.calls[1]![0])).toBe(`${BASE}/aprovar`)
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({ chave: 'k1' })
  })

  it('perguntar → usuário recusa: /descartar e "O usuário recusou."', async () => {
    fetchMock
      .mockResolvedValueOnce(resposta({ tipo: 'perguntar', classe: 'confirmar', chave: 'k2', exibir: {} }))
      .mockResolvedValueOnce(resposta({ ok: true }))
    const { s, ask, canUse } = await subir()
    const pendente = canUse('mcp__2dev__pedidos_cancelar', ENTRADA, sinal())
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1))
    s.resolvePermission({ id: (ask.mock.calls[0]![0] as { id: string }).id, behavior: 'deny' })
    expect(await pendente).toEqual({ behavior: 'deny', message: MSG_RECUSOU })
    await flush()
    expect(String(fetchMock.mock.calls[1]![0])).toBe(`${BASE}/descartar`)
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({ chave: 'k2' })
  })

  it('2Dev fora do ar → nega com a mensagem de conexão', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const { ask, canUse } = await subir()
    expect(await canUse('mcp__2dev__pedidos_listar', ENTRADA, sinal())).toEqual({ behavior: 'deny', message: MSG_SEM_CONEXAO })
    expect(ask).not.toHaveBeenCalled()
  })
})
