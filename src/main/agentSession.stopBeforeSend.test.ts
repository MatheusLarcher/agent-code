// @vitest-environment node
// Parar logo depois do Enter: o Stop chega enquanto o `send()` ainda prepara a
// mensagem (memórias, catálogos…). Antes ela saía depois do Stop e o agente
// respondia; agora a marca do Stop (userStopFence.ts) a descarta antes de chegar
// ao CLI, o turno fecha e a próxima mensagem leva o aviso do cancelamento.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserController } from './browserController'
vi.mock('./memoria/orquestracao/escolhaNova', async () => ({ selectMemoriesWithBuscaNova: async () => null }))
vi.mock('@anthropic-ai/claude-agent-sdk', async () => ({
  ...await vi.importActual('@anthropic-ai/claude-agent-sdk'),
  query: () => ({ [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }), reloadSkills: async () => ({ skills: [] }), close: vi.fn() })
}))
vi.mock('./config', () => ({ loadConfig: () => ({ windowsControlEnabled: false, ollama: { apiKey: '' } }) }))
vi.mock('./store', () => ({ getCacheInfo: () => ({ dir: '', localDir: '', memoriesDir: '', skillsDir: '' }) }))
vi.mock('./codexAuth', () => ({ isCodexConnected: () => true }))
vi.mock('./codexProxy', () => ({ ensureCodexProxyRunning: vi.fn(), FAST_MODE_TOKEN_SUFFIX: '+fast' }))
vi.mock('./skillManager', () => ({ ensureNativeSkillRoot: () => ({ root: '', errors: [] }), exposeCacheSkills: vi.fn(), managedSkillsFilesystemVersion: () => '', syncCacheSkills: vi.fn() }))
vi.mock('./typesafe', () => ({ typeSafeMemorySelectionActive: async () => false, selectMemoriesWithTypeSafe: async () => null }))
vi.mock('./projectOutline', () => ({ buildProjectOutline: async () => '' }))
vi.mock('./memory/memoryRuntime', () => ({ memoryService: () => null, readSecret: async () => null, readSecretsForPrompt: async () => [], secretSink: () => null, secretVaultEnabled: () => false }))
vi.mock('./persistence/lifecycle', () => ({ storageLifecycle: { repository: () => ({ countConversationsByProject: async () => [], loadConversations: async () => [] }) } }))
vi.mock('./tasks/taskRuntime', () => ({ taskLedger: () => null }))
import { AgentSession } from './agentSession'
import { markSendStopped } from './userStopFence'

type Pushed = { uuid?: string; message: { content: unknown } }
let current: AgentSession | null = null
afterEach(() => { current?.dispose(); current = null })

function session(convId: string) {
  current = new AgentSession({ convId, cwd: '/p', model: 'claude-sonnet-5-5' }, {} as BrowserController, vi.fn(), vi.fn(), vi.fn())
  const s = current
  const pushed = (): Pushed[] => (s as unknown as { input: { values: Pushed[] } }).input.values
  const textOf = (m: Pushed): string => (typeof m.message.content === 'string' ? m.message.content : JSON.stringify(m.message.content))
  const idle = (): boolean => !(s as unknown as { turnActive: boolean }).turnActive
  /** O Stop da tela: a marca da mensagem em voo (agent:interrupt com o uuid) e o interrupt. */
  const stop = async (uuid: string): Promise<void> => {
    markSendStopped(convId, uuid)
    await s.interrupt()
  }
  return { s, pushed, textOf, idle, stop }
}

describe('AgentSession — Parar logo depois de enviar', () => {
  it('Stop durante o preparo da 1ª mensagem: ela não chega ao CLI e o turno fecha', async () => {
    const { s, pushed, idle, stop } = session('stop-1')
    const sending = s.send('primeira', undefined, 'u-1')
    await stop('u-1')
    await sending
    expect(pushed().some((m) => m.uuid === 'u-1')).toBe(false)
    expect(idle()).toBe(true)
  })

  it('vale para a 2ª mensagem; a 3ª sai normal e leva o aviso de que a anterior foi cancelada', async () => {
    const { s, pushed, textOf, idle, stop } = session('stop-2')
    await s.send('primeira', undefined, 'u-1')
    expect(pushed().map((m) => m.uuid)).toEqual(['u-1'])
    ;(s as unknown as { handleMessage(m: unknown): void }).handleMessage({
      type: 'result', subtype: 'success', is_error: false, duration_ms: 1, result: 'ok', usage: {}, user_message_uuid: 'u-1'
    })
    const sending = s.send('segunda', undefined, 'u-2')
    await stop('u-2')
    await sending
    expect(pushed().map((m) => m.uuid)).toEqual(['u-1'])
    expect(idle()).toBe(true)
    await s.send('terceira', undefined, 'u-3')
    const last = pushed().at(-1)!
    expect(last.uuid).toBe('u-3')
    expect(textOf(last)).toMatch(/cancelou a mensagem anterior/)
    expect(textOf(last)).toContain('terceira')
  })

  it('o CLI aceitou o interrupt: a cancelada não consome a nota — ela vai na próxima', async () => {
    const { s, pushed, textOf, stop } = session('stop-3')
    ;(s as unknown as { q: unknown }).q = { interrupt: async () => ({ still_queued: [] }), stopTask: async () => undefined, close: vi.fn() }
    // O CLI aceita o Stop (nota pendente) e o preparo da mensagem parada lê a nota
    // antes de descobrir a marca: a nota tem de voltar para a próxima.
    await stop('u-2')
    expect((s as unknown as { canceledPending: boolean }).canceledPending).toBe(true)
    await s.send('segunda', undefined, 'u-2')
    expect(pushed().some((m) => m.uuid === 'u-2')).toBe(false)
    await s.send('terceira', undefined, 'u-3')
    expect(textOf(pushed().at(-1)!)).toMatch(/CANCELOU manualmente/)
  })

  it('Stop no handler do envio, antes da sessão: a próxima mensagem leva o aviso', async () => {
    const { s, pushed, textOf } = session('stop-5')
    s.noteSendStoppedEarly()
    await s.send('segunda', undefined, 'u-2')
    expect(textOf(pushed().at(-1)!)).toMatch(/cancelou a mensagem anterior/)
    await s.send('terceira', undefined, 'u-3')
    expect(textOf(pushed().at(-1)!)).not.toMatch(/cancelou/i)
  })

  it('Stop de outra mensagem não descarta esta', async () => {
    const { s, pushed, stop } = session('stop-4')
    const sending = s.send('pedido', undefined, 'u-1')
    await stop('outra')
    await sending
    expect(pushed().map((m) => m.uuid)).toEqual(['u-1'])
  })
})
