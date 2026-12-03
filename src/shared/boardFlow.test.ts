import { describe, expect, it } from 'vitest'
import { boardFlowConfig, boardItemAgingDays, DEFAULT_BOARD_FLOW, type BoardItem } from './ipc'

const DIA = 24 * 60 * 60_000
const AGORA = Date.parse('2026-11-30T15:00:00Z')

function cartao(o: Partial<BoardItem>, dias: number): BoardItem {
  return {
    id: 'x', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'agent', sourceId: 'x', sourceTitle: 't', sourceStatus: 'pending',
    activeForm: null, seq: 0, poTitle: null, poNote: null, poStatus: null, poReason: null, poAt: null, poUserAction: null, poReplyKind: null,
    dismissedAt: null, revision: 1, parentId: null, createdAt: '', updatedAt: new Date(AGORA - dias * DIA).toISOString(), ...o
  } as unknown as BoardItem
}

describe('métricas de fluxo do quadro', () => {
  it('parado além do limite da coluna: 2 dias em "Fazendo", 5 em "A fazer" (padrão)', () => {
    expect(boardItemAgingDays(cartao({ sourceStatus: 'in_progress' }, 1), AGORA)).toBeNull()
    expect(boardItemAgingDays(cartao({ sourceStatus: 'in_progress' }, 3), AGORA)).toBe(3)
    expect(boardItemAgingDays(cartao({ sourceStatus: 'pending' }, 4), AGORA)).toBeNull()
    expect(boardItemAgingDays(cartao({ sourceStatus: 'pending' }, 6), AGORA)).toBe(6)
  })

  it('concluído, dispensado e "esperando você" não ganham o selo', () => {
    expect(boardItemAgingDays(cartao({ sourceStatus: 'completed' }, 30), AGORA)).toBeNull()
    expect(boardItemAgingDays(cartao({ dismissedAt: '2026-11-01T00:00:00Z' }, 30), AGORA)).toBeNull()
    expect(boardItemAgingDays(cartao({ poStatus: 'pending', poUserAction: 'Autorizar' }, 30), AGORA)).toBeNull()
  })

  it('os limites vêm da configuração; config antiga sem o bloco usa o padrão', () => {
    expect(boardFlowConfig({})).toEqual(DEFAULT_BOARD_FLOW)
    const flow = boardFlowConfig({ flow: { ...DEFAULT_BOARD_FLOW, aFazerDias: 10 } })
    expect(boardItemAgingDays(cartao({ sourceStatus: 'pending' }, 6), AGORA, flow)).toBeNull()
  })
})
