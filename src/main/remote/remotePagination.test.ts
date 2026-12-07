import { describe, expect, it } from 'vitest'
import { RemoteConversationStore } from './remoteConversations'
import { centralPage, conversationPage } from './remotePagination'

const c = (i: number) => ({ id: `c${i}`, title: `Conversa ${i}`, cwd: '/p', updatedAt: i, busy: false, connected: false, messages: [{ kind: 'user', id: `u${i}`, text: 'segredo'.repeat(10000) }] })
const url = (query = '') => new URL(`http://pc/api/state?${query}`)
const page = (store: RemoteConversationStore, query = '') => conversationPage(store, url(query)) as { conversations: ReturnType<RemoteConversationStore['summaries']>; conversationPage: { nextCursor: string | null; removed: string[] } }

describe('paginação do catálogo remoto', () => {
  it('só serializa dez recentes, sem mensagens, perguntas ou feed da Central; preserva etapas do main', () => {
    const etapas = { total: 3, done: 1 } as never
    const store = new RemoteConversationStore(undefined, () => etapas)
    store.apply({ conversations: Array.from({ length: 25 }, (_, i) => c(i)) })
    const result = page(store)
    expect(result.conversations.map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => `c${24 - i}`))
    expect(JSON.stringify(result)).not.toContain('segredo')
    expect(result.conversations[0]).toMatchObject({ etapas })
    expect(result.conversations[0]).not.toHaveProperty('messages')
    expect(result.conversations[0]).not.toHaveProperty('questions')
  })
  it('cursor estável após inserção/remoção, seleção direta e IDs ausentes', () => {
    const store = new RemoteConversationStore()
    store.apply({ conversations: Array.from({ length: 25 }, (_, i) => c(i)) })
    const first = page(store)
    store.apply({ delta: true, conversations: [c(100)], removed: ['c23'] })
    const next = page(store, `before=${first.conversationPage.nextCursor}`)
    expect(next.conversations.map((c) => c.id)).toEqual(Array.from({ length: 10 }, (_, i) => `c${14 - i}`))
    const selected = page(store, `onlyIds=1&ids=${encodeURIComponent(JSON.stringify(['c0', 'c23']))}`)
    expect(selected.conversations.map((c) => c.id)).toEqual(['c0'])
    expect(selected.conversationPage.removed).toEqual(['c23'])
  })
  it('conversa que cruza o cursor ao ser atualizada não some: aparece no poll e nas páginas seguintes', () => {
    const store = new RemoteConversationStore()
    store.apply({ conversations: Array.from({ length: 25 }, (_, i) => c(i)) })
    const first = page(store)
    const cursor = first.conversationPage.nextCursor!
    store.apply({ delta: true, conversations: [{ ...c(14), updatedAt: 100 }, c(101), c(102)] })
    const poll = page(store, `snapshot=${cursor}`)
    expect(poll.conversations.map((x) => x.id)).toContain('c14')
    const next = page(store, `before=${cursor}`)
    const rest = page(store, `before=${next.conversationPage.nextCursor}`)
    const seen = new Set([...first.conversations, ...next.conversations, ...rest.conversations].map((x) => x.id))
    expect(seen.size).toBe(25)
    expect([...seen]).toContain('c14')
    expect(rest.conversationPage.nextCursor).toBeNull()
  })
  it('snapshot descartado (PC reiniciou ou LRU cheio): poll e "mostrar mais" seguem sem erro, na mesma posição', () => {
    const fill = (store: RemoteConversationStore): void => store.apply({ conversations: Array.from({ length: 25 }, (_, i) => c(i)) })
    const original = new RemoteConversationStore()
    fill(original)
    const first = page(original)
    const cursor = first.conversationPage.nextCursor!
    // Mesmo catálogo, store novo = sem nenhum snapshot em memória.
    const restarted = new RemoteConversationStore()
    fill(restarted)
    const poll = page(restarted, `snapshot=${cursor}`)
    expect(poll.conversations).toHaveLength(10)
    const renewed = poll.conversationPage.nextCursor
    expect(renewed).toBeTruthy()
    expect(renewed).not.toBe(cursor)
    // O cursor renovado já funciona e a página seguinte continua do 11º.
    const more = page(restarted, `before=${renewed}`)
    expect(more.conversations.map((x) => x.id)).toEqual(Array.from({ length: 10 }, (_, i) => `c${14 - i}`))
    // Cursor antigo direto no "mostrar mais" também degrada em vez de dar erro.
    expect(page(restarted, `before=${cursor}`).conversations).toHaveLength(10)
    // Poll seguinte com cursor válido não troca o cursor do celular.
    expect(page(restarted, `snapshot=${renewed}`).conversationPage.nextCursor).toBeNull()
  })
  it('limita e valida parâmetros na fronteira', () => {
    const store = new RemoteConversationStore()
    for (const query of ['limit=0', 'limit=51', 'limit=2.5', 'before=bad', 'ids={}', `ids=${encodeURIComponent(JSON.stringify(Array(101).fill('a')))}`]) {
      expect(() => page(store, query)).toThrow()
    }
  })
  it('Central só entrega o feed na consulta própria, em lotes de trinta', () => {
    const store = new RemoteConversationStore()
    const entries = Array.from({ length: 80 }, (_, i) => ({ id: `e${i}`, kind: 'request', text: 'texto' })) as never
    store.apply({ conversations: [{ ...c(0), id: 'central', central: { entries, rail: [], questions: [] } }] })
    expect(page(store).conversations[0]).not.toHaveProperty('central')
    const latest = centralPage(store, url()) as { central: { entries: { id: string }[] }; hasOlder: boolean }
    expect(latest.central.entries).toHaveLength(30)
    expect(latest.central.entries[0].id).toBe('e50')
    const older = centralPage(store, url('before=e50')) as typeof latest
    expect(older.central.entries[0].id).toBe('e20')
    expect(older.hasOlder).toBe(true)
  })
})
