import { describe, expect, it, vi } from 'vitest'
import { RemoteClient } from './client'
import { mergeConversations, refreshKnown } from './conversationPaging'
import { prependHistory, reconcileHistory } from './historySync'
import type { ChatMsg, ConvSummary, StateResponse } from './types'

const c = (id: string, updatedAt = 1): ConvSummary => ({ id, title: id, cwd: '/p', updatedAt, busy: false, connected: false })
const m = (id: string, text = id): ChatMsg => ({ kind: 'assistant-text', id, text, final: true })

describe('paginação no celular', () => {
  it('cliente busca páginas na rede, conserva cursor no poll e seleciona conversa fora da página', async () => {
    const client = new RemoteClient({ pickInitialConv: () => null })
    const calls: URL[] = []
    vi.spyOn(client, 'request').mockImplementation(async <T>(path: string) => {
      const u = new URL(path, 'http://pc')
      calls.push(u)
      const ids = JSON.parse(u.searchParams.get('ids') ?? '[]') as string[]
      const conversations = u.pathname === '/api/state' ? [c('recente', 20)]
        : u.searchParams.has('before') ? [c('antiga')]
        : ids.map((id) => c(id, id === 'recente' ? 20 : 1))
      return (u.pathname === '/api/history' ? { messages: [], hasOlder: false } : {
        conversations, conversationPage: { nextCursor: u.searchParams.has('before') ? 'segunda' : u.searchParams.has('snapshot') ? null : 'primeira' }
      }) as T
    })
    await client.fetchState()
    expect(client.state.conversations.map((c) => c.id)).toEqual(['recente'])
    await client.loadMoreConversations()
    expect(calls.some((u) => u.pathname === '/api/conversations' && u.searchParams.get('before') === 'primeira')).toBe(true)
    await client.fetchState()
    expect(client.state.conversations.map((c) => c.id)).toEqual(['recente', 'antiga'])
    expect(client.state.conversationCursor).toBe('segunda')
    expect(calls.some((u) => u.pathname === '/api/state' && u.searchParams.get('snapshot') === 'segunda')).toBe(true)
    client.selectConv('fora')
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(client.state.conversations.some((c) => c.id === 'fora')).toBe(true)
    expect(calls.some((u) => u.searchParams.get('ids') === '["fora"]')).toBe(true)
    expect(calls.some((u) => u.pathname === '/api/history' && u.searchParams.get('limit') === '30')).toBe(true)
  })
  it('refresh conserva páginas, remove excluídas e atualiza sem duplicar', () => {
    const prev = [c('antiga'), c('recente', 10), c('apagada')]
    const result = mergeConversations(prev, { conversations: [c('recente', 20), c('nova', 30)], conversationPage: { nextCursor: 'x', removed: ['apagada'] } })
    expect(result.map((c) => c.id)).toEqual(['nova', 'recente', 'antiga'])
  })
  it('refresh só pede IDs conhecidos em lotes de no máximo cem', async () => {
    const calls: URL[] = []
    await refreshKnown(Array.from({ length: 235 }, (_, i) => `c${i}`), async <T>(path: string) => {
      calls.push(new URL(path, 'http://pc'))
      return { conversations: [], conversationPage: { nextCursor: null } } as T
    })
    expect(calls.map((u) => JSON.parse(u.searchParams.get('ids')!).length)).toEqual([100, 100, 35])
    expect(calls.every((u) => u.searchParams.get('onlyIds') === '1')).toBe(true)
  })
  it('não duplica sobreposição ao buscar anteriores e preserva evento que chegou durante a resposta', () => {
    const start = [m('1'), m('2')]
    const live = [start[0], m('2', 'atualizado'), m('3')]
    expect(prependHistory([m('0'), m('1')], live).map((m) => m.id)).toEqual(['0', '1', '2', '3'])
    const result = reconcileHistory(start, live, [m('1'), m('2')], false)
    expect(result.map((m) => m.id)).toEqual(['1', '2', '3'])
    expect(result[1]).toMatchObject({ text: 'atualizado' })
  })
  it('reconnect conserva histórico carregado maior que o teto de uma página', () => {
    const previous = Array.from({ length: 350 }, (_, i) => m(String(i)))
    const result = reconcileHistory(previous, previous, Array.from({ length: 200 }, (_, i) => m(String(160 + i))), true)
    expect(result).toHaveLength(360)
    expect(new Set(result.map((m) => m.id)).size).toBe(360)
    expect(result[0].id).toBe('0')
  })
  it('compatibilidade com PC antigo ainda substitui a lista completa', () => {
    const data: StateResponse = { conversations: [c('novo')] }
    expect(mergeConversations([c('velho')], data)).toEqual(data.conversations)
  })
})
