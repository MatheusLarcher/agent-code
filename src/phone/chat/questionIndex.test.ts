import { describe, expect, it } from 'vitest'
import type { ChatMsg } from '../core/types'
import { reconcileQuestions } from './questionIndex'

const user = (id: string, text: string, queued?: boolean): ChatMsg => ({ kind: 'user', id, text, ...(queued ? { queued } : {}) }) as ChatMsg

describe('índice de perguntas', () => {
  it('sem índice, usa as mensagens à mão', () => {
    expect(reconcileQuestions(undefined, [user('u1', 'a'), { kind: 'system', text: 'x' } as unknown as ChatMsg, user('u2', 'b')], new Set()).map((q) => [q.id, q.position])).toEqual([['u1', 0], ['u2', 2]])
  })
  it('com índice, soma perguntas novas e fila das mensagens recebidas depois', () => {
    const index = [{ id: 'u1', text: 'a', position: 0 }, { id: 'u2', text: 'b', position: 40 }, { id: 'q1', text: 'fila', position: 41, queued: true }]
    const out = reconcileQuestions(index, [user('u2', 'b'), user('u3', 'nova'), user('local', 'fila', true), user('u4', 'outra fila', true)], new Set(['q1']))
    expect(out.map((q) => q.id)).toEqual(['u1', 'u2', 'q1', 'u3', 'u4'])
    expect(out.find((q) => q.id === 'u3')!.position).toBeGreaterThan(41)
  })
  it('pergunta que saiu da fila deixa de aparecer como fila', () => {
    const index = [{ id: 'q1', text: 'fila', position: 5, queued: true }]
    expect(reconcileQuestions(index, [user('u9', 'fila')], new Set()).map((q) => q.id)).toEqual(['u9'])
  })
})
