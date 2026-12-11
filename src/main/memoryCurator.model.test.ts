// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

const calls: Array<{ prompt: string; options: Record<string, unknown> }> = []

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: (args: { prompt: string; options: Record<string, unknown> }) => {
    calls.push(args)
    return (async function* () {
      yield { type: 'result', subtype: 'success', is_error: false }
    })()
  }
}))
vi.mock('./observerQuery', () => ({ claudeObserverEnv: async () => null }))
vi.mock('./memory/memoryTools', () => ({ createMemoryMcpServer: () => ({}) }))
vi.mock('./memory/memoryRuntime', () => ({
  memoryService: () => ({ reconcile: async () => {} }),
  secretSink: () => null,
  secretVaultEnabled: () => false
}))

import { CURATOR_MARKER, runMemoryCuratorAgent } from './memoryCurator'

describe('memory curator — sessão do SDK', () => {
  it('chama query() com o Haiku explícito e o lote no prompt', async () => {
    await runMemoryCuratorAgent({
      memoriesDir: 'C:/memorias',
      sources: ['a.jsonl', 'b.jsonl'],
      batch: 2,
      batches: 3,
      transcript: 'Fonte: a.jsonl\n\nUSER: oi'
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].options.model).toBe('claude-haiku-5-5')
    expect(calls[0].prompt.startsWith(CURATOR_MARKER)).toBe(true)
    expect(calls[0].prompt).toContain('Lote 2/3: 2 conversa(s)')
    expect(calls[0].prompt).toContain('USER: oi')
  })
})
