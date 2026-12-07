import { describe, expect, it } from 'vitest'
import type { BoardItem } from '../../../shared/ipc'
import { instantaneo, mudancaDoCartao, mudancasDoQuadro } from './quadroNaoLidos'

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'a', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'agent', sourceId: 'pedido:1', sourceTitle: 'Tela de login',
    sourceStatus: 'in_progress', activeForm: null, seq: 0, poTitle: null, poNote: null, poStatus: null, poReason: null, poAt: null,
    dismissedAt: null, revision: 1, createdAt: '', updatedAt: '', ...over
  }
}

describe('mudancaDoCartao', () => {
  it('cartão nunca visto é novo', () => {
    expect(mudancaDoCartao(card(), undefined)).toEqual({ id: 'a', tipo: 'novo', titulo: 'Tela de login', texto: 'Novo: Tela de login' })
  })
  it('visto em andamento e agora concluído', () => {
    expect(mudancaDoCartao(card({ poStatus: 'completed' }), instantaneo(card()))?.texto).toBe('✓ Concluído: Tela de login')
  })
  it('a ação do usuário apareceu: você precisa', () => {
    expect(mudancaDoCartao(card({ poStatus: 'pending', poUserAction: 'Autorizar o deploy' }), instantaneo(card()))?.texto).toBe('⚠ Você precisa: Autorizar o deploy')
  })
  it('estava concluído e voltou: reaberto', () => {
    expect(mudancaDoCartao(card({ poStatus: 'pending' }), instantaneo(card({ poStatus: 'completed' })))?.texto).toBe('Reaberto: Tela de login')
  })
  it('só mudou o checklist ou o andamento: nada', () => {
    expect(mudancaDoCartao(card({ poStatus: 'pending' }), instantaneo(card()))).toBeNull()
    expect(mudancaDoCartao(card({ revision: 9 }), instantaneo(card()))).toBeNull()
  })
})

describe('mudancasDoQuadro', () => {
  it('sem nada visto ainda (primeira abertura) não marca nada', () => {
    expect(mudancasDoQuadro([card()], null)).toEqual([])
  })
  it('"você precisa" vem primeiro; cartão dispensado não entra', () => {
    const vistos = { a: instantaneo(card()), b: instantaneo(card({ id: 'b' })) }
    const lista = mudancasDoQuadro(
      [card({ poStatus: 'completed' }), card({ id: 'b', poStatus: 'pending', poUserAction: 'Escolher a cor' }), card({ id: 'z', dismissedAt: 'x' })],
      vistos
    )
    expect(lista.map((m) => m.tipo)).toEqual(['voce', 'concluido'])
  })
})
