import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RemoteClient } from './client'
import { saveConfig } from './config'

class FakeEventSource {
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  close(): void { /* nada */ }
}
const STATE = { conversations: [{ id: 'c1', title: 'Um', cwd: 'C:\\p', busy: false, connected: true, updatedAt: 2, queued: [] }] }
const flush = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve() }

describe('ressincronização silenciosa do histórico', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', FakeEventSource)
    saveConfig({ base: 'http://pc:8765', token: 'tok', lan: '' })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('âncora sumida: um pedido só, volta à janela recente e o resto fica no botão', async () => {
    let all = Array.from({ length: 300 }, (_, i) => ({ kind: 'user', id: `m${i}`, text: `msg ${i}` }))
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input)
      if (u.pathname === '/api/state') return new Response(JSON.stringify(STATE))
      calls.push(u.search.replace(/[?&](token|dev|devname)=[^&]*/g, ''))
      const limit = Number(u.searchParams.get('limit') ?? 30)
      const before = u.searchParams.get('before')
      const end = before ? all.findIndex((m) => m.id === before) : all.length
      const start = Math.max(0, end - limit)
      return new Response(JSON.stringify({ messages: all.slice(start, end), hasOlder: start > 0 }))
    }))
    const client = new RemoteClient({ pickInitialConv: () => 'c1' })
    client.start()
    await flush()
    expect(client.state.messages).toHaveLength(30)
    // O PC apagou a âncora (m299) e acrescentou muitas mensagens novas.
    all = [...all.slice(0, 299).filter((m) => m.id !== 'm298'), ...Array.from({ length: 100 }, (_, i) => ({ kind: 'user', id: `n${i}`, text: `novo ${i}` }))]
    calls.length = 0
    await client.loadHistory('c1', true)
    expect(calls).toHaveLength(1)
    expect(client.state.messages.at(-1)?.id).toBe('n99')
    expect(client.state.messages.length).toBeLessThanOrEqual(200)
    expect(client.state.hasOlder).toBe(true)
  })

  it('cursor renovado pelo PC (snapshot expirou) troca o guardado e o "mostrar mais" continua', async () => {
    const conv = (i: number) => ({ id: `c${i}`, title: `C${i}`, cwd: 'C:\\p', busy: false, connected: true, updatedAt: i, queued: [] })
    const seen: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const u = new URL(input)
      seen.push(`${u.pathname}${u.searchParams.get('snapshot') ? ' snapshot=' + u.searchParams.get('snapshot') : ''}${u.searchParams.get('before') ? ' before=' + u.searchParams.get('before') : ''}`)
      if (u.pathname === '/api/state') {
        const snap = u.searchParams.get('snapshot')
        // Primeiro poll sem snapshot: cursor A. Depois o PC "reiniciou": só aceita B.
        return new Response(JSON.stringify({ conversations: [conv(9)], conversationPage: { nextCursor: snap === 'A' ? 'B' : snap ? null : 'A', removed: [] } }))
      }
      if (u.pathname === '/api/conversations' && u.searchParams.get('onlyIds')) return new Response(JSON.stringify({ conversations: [], conversationPage: { nextCursor: null, removed: [] } }))
      if (u.pathname === '/api/conversations') {
        if (u.searchParams.get('before') !== 'B') return new Response(JSON.stringify({ error: 'cursor expirado' }), { status: 400 })
        return new Response(JSON.stringify({ conversations: [conv(1)], conversationPage: { nextCursor: null, removed: [] } }))
      }
      return new Response(JSON.stringify({ messages: [], hasOlder: false }))
    }))
    const client = new RemoteClient({ pickInitialConv: () => '' })
    client.store.set({ base: 'http://pc:8765', token: 'tok' })
    await client.fetchState()
    expect(client.state.conversationCursor).toBe('A')
    await client.fetchState()
    expect(client.state.conversationCursor).toBe('B')
    await client.fetchState()
    expect(client.state.conversationCursor).toBe('B')
    await client.loadMoreConversations()
    expect(client.state.conversations.map((c) => c.id)).toEqual(expect.arrayContaining(['c9', 'c1']))
    expect(client.state.conversationCursor).toBeNull()
  })
})
