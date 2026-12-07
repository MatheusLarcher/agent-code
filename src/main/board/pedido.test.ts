// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BoardItem, TaskItem } from '../../shared/ipc'
import { cartaoQueContinua, checklistDe, ehPedido, tituloProvisorio } from './pedido'

const t = (id: string, content: string, status: TaskItem['status'] = 'pending'): TaskItem => ({ id, content, status, activeForm: '' })

function pedido(patch: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-pedido-1', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'agent', sourceId: 'pedido:1',
    sourceTitle: 'Tela', sourceStatus: 'in_progress', activeForm: null, seq: 0, poTitle: null, poNote: null, poStatus: null,
    poReason: null, poAt: null, dismissedAt: null, revision: 1, createdAt: 'x', updatedAt: 'x',
    checklist: [{ id: '1', texto: 'Criar formulário', status: 'completed' }, { id: '2', texto: 'Validar', status: 'pending' }],
    ...patch
  }
}

describe('cartão de pedido', () => {
  it('checklistDe usa id, texto e status do passo', () => {
    expect(checklistDe([t('1', 'Criar formulário', 'completed')])).toEqual([{ id: '1', texto: 'Criar formulário', status: 'completed' }])
  })

  it('lista continuada → mesmo cartão (um passo com o mesmo id e texto)', () => {
    const card = pedido()
    expect(cartaoQueContinua([card], [t('2', 'Validar', 'completed'), t('3', 'Testar')])).toBe(card)
  })

  it('lista nova sem passos em comum → null', () => {
    expect(cartaoQueContinua([pedido()], [t('9', 'Outra coisa')])).toBeNull()
  })

  it('mesmo id com outro texto é lista nova (o agente recomeçou a numeração)', () => {
    expect(cartaoQueContinua([pedido()], [t('1', 'Deploy na VPS')])).toBeNull()
  })

  it('cartão concluído pelo PO nunca é continuado', () => {
    expect(cartaoQueContinua([pedido({ poStatus: 'completed' })], [t('2', 'Validar')])).toBeNull()
  })

  it('cartão dispensado e cartão que não é de pedido não continuam', () => {
    expect(cartaoQueContinua([pedido({ dismissedAt: 'x' })], [t('2', 'Validar')])).toBeNull()
    expect(cartaoQueContinua([pedido({ sourceId: 'l:2' })], [t('2', 'Validar')])).toBeNull()
    expect(ehPedido(pedido())).toBe(true)
  })

  it('com dois candidatos, continua o mais recente', () => {
    const velho = pedido({ id: 'a', seq: 1 })
    const novo = pedido({ id: 'b', seq: 5 })
    expect(cartaoQueContinua([velho, novo], [t('2', 'Validar')])?.id).toBe('b')
  })

  it('tituloProvisorio corta em 80 com reticências e usa só a primeira linha', () => {
    expect(tituloProvisorio('  Faz a tela de login  \nmais detalhes')).toBe('Faz a tela de login')
    const longo = tituloProvisorio('a'.repeat(100))
    expect(longo).toHaveLength(80)
    expect(longo.endsWith('…')).toBe(true)
  })
})
