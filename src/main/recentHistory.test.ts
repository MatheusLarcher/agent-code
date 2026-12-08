import { describe, expect, it } from 'vitest'
import type { VersionedConversation } from './persistence/types'
import { loadRecentHistory, renderRecentHistory } from './recentHistory'

const NOW = new Date(2026, 11, 8, 15, 0).getTime()
const HOUR = 60 * 60 * 1000

function conv(id: string, cwd: string, title: string, updatedAt: number, messages: unknown[] = []): VersionedConversation {
  return { id, updatedAt: new Date(updatedAt).toISOString(), payload: { cwd, title, updatedAt, messages } } as unknown as VersionedConversation
}

describe('[HISTORICO_RECENTE]', () => {
  const rows = [
    conv('a', 'C:\\GitHub\\crm', 'Bug do login', NOW - HOUR, [
      { kind: 'user', text: 'ontem' },
      { kind: 'assistant-text', text: 'resp ontem', answer: true, ts: NOW - 30 * HOUR },
      { kind: 'user', text: 'corrige o login '.repeat(30) },
      { kind: 'assistant-text', text: 'parcial' },
      { kind: 'assistant-text', text: 'Corrigido.', answer: true, ts: NOW - HOUR },
      { kind: 'user', text: 'cancelada', canceled: true },
      { kind: 'assistant-text', text: 'nao vai', answer: true, ts: NOW - HOUR / 2 }
    ]),
    conv('b', 'C:\\GitHub\\mapa', 'Rota nova', NOW - 3 * 24 * HOUR),
    conv('velha', 'C:\\GitHub\\mapa', 'Antiga', NOW - 10 * 24 * HOUR),
    conv('self', 'C:\\GitHub\\crm', 'Esta conversa', NOW)
  ]
  const block = renderRecentHistory('self', rows, NOW)

  it('lista a semana por projeto, sem a própria conversa nem as antigas', () => {
    expect(block).toContain('- crm (C:\\GitHub\\crm)\n  - 08/12 "Bug do login"')
    expect(block).toContain('- mapa (C:\\GitHub\\mapa)\n  - 05/12 "Rota nova"')
    expect(block).not.toContain('Antiga')
    expect(block).not.toContain('Esta conversa')
  })

  it('mensagens de hoje: começo do pedido + resposta final, sem as de ontem nem as canceladas', () => {
    expect(block).toContain('- 14:00 "Bug do login" (crm)\n  Usuário: "corrige o login')
    expect(block).toContain('…"\n  Resposta: "Corrigido."')
    expect(block).not.toContain('resp ontem')
    expect(block).not.toContain('nao vai')
    expect(block).not.toContain('parcial')
  })

  it('sem conversa na semana: nada', async () => {
    const source = { countConversationsByProject: async () => [], loadConversations: async () => [] }
    expect(await loadRecentHistory(source, 'self', NOW)).toBe('')
  })
})
