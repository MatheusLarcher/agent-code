// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { BoardItem } from '../../shared/ipc'
import { PO_PEDIDO_ABERTOS, PO_PEDIDO_ABERTOS_FORA, buildPoRequest, type PoRequestInput } from './poRequest'

/**
 * O fechamento mostra ao PO os cartões que a conversa deixou abertos. Sem isso cada turno virava
 * um cartão novo e o "a fazer" de antes nunca era julgado de novo — o trabalho terminava no turno
 * seguinte (resposta do usuário, serviço de fundo) e o cartão ficava parado no quadro.
 */

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-po-1', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'po', sourceId: null,
    sourceTitle: 'Atualizar o port', sourceStatus: 'pending', activeForm: null, seq: 0, poTitle: null, poNote: null,
    poStatus: null, poReason: 'atualização em andamento', poAt: null, dismissedAt: null, revision: 1, createdAt: '',
    updatedAt: '2026-12-12T19:00:00.000Z', ...over
  } as BoardItem
}

function pedido(cards: BoardItem[], over: Partial<PoRequestInput> = {}): string {
  return buildPoRequest({
    config: { po: { model: 'm' } } as never, convId: 'c', cwd: 'C:/p', projectId: 'p', phase: 'close', cards,
    userText: 'pode fazer', calls: [], reply: 'O port foi atualizado.', ledgerTasks: [], background: [], returned: [],
    correlationId: 'x', ...over
  }).prompt
}

const secao = (prompt: string): string[] => {
  const linhas = prompt.split('\n')
  const i = linhas.indexOf('CARTÕES ABERTOS:')
  if (i < 0) return []
  const fim = linhas.indexOf('', i)
  return linhas.slice(i + 1, fim < 0 ? undefined : fim)
}

describe('cartões abertos no fechamento do PO', () => {
  it('o cartão "a fazer" da conversa vai com o id, o que falta e o que espera o usuário', () => {
    const p = pedido([card({ poUserAction: 'Fechar o jogo' })])
    expect(secao(p)).toEqual(['  bi-po-1 — Atualizar o port — falta: atualização em andamento — espera você: Fechar o jogo'])
  })

  it('ficam de fora: concluído, dispensado, o cartão do pedido e a etapa do Planejador', () => {
    const doPedido = card({ id: 'bi-pedido-1', origin: 'agent', sourceId: 'pedido:1', sourceStatus: 'in_progress' })
    const p = pedido(
      [
        card({ id: 'bi-feito', sourceStatus: 'completed' }),
        card({ id: 'bi-feito-po', poStatus: 'completed' }),
        card({ id: 'bi-dispensado', dismissedAt: '2026-12-12T19:01:00.000Z' }),
        card({ id: 'bi-etapa', sourceTitle: '[api-1] Criar endpoint' }),
        doPedido,
        card({ id: 'bi-aberto' }),
        card({ id: 'bi-fazendo', poStatus: 'in_progress' })
      ],
      { pedido: doPedido }
    )
    expect(secao(p).map((l) => l.trim().split(' ')[0])).toEqual(['bi-aberto', 'bi-fazendo'])
  })

  it('de outra conversa só entra o "a fazer" que o quadro da rodada marcou, e sai marcado', () => {
    const p = pedido(
      [card({ id: 'bi-fora', conversationId: 'outra', poReason: null }), card({ id: 'bi-fora-adotado', conversationId: 'outra' })],
      { foreign: new Set(['bi-fora']) }
    )
    expect(secao(p)).toEqual(['  bi-fora (outra conversa) — Atualizar o port'])
  })

  it('os mais recentes primeiro, com teto para a conversa e para as outras', () => {
    const daqui = Array.from({ length: PO_PEDIDO_ABERTOS + 3 }, (_, i) =>
      card({ id: `bi-${i}`, updatedAt: `2026-12-12T19:${String(10 + i).padStart(2, '0')}:00.000Z` })
    )
    const fora = Array.from({ length: PO_PEDIDO_ABERTOS_FORA + 2 }, (_, i) => card({ id: `bi-f${i}`, conversationId: 'outra' }))
    const ids = secao(pedido([...daqui, ...fora], { foreign: new Set(fora.map((c) => c.id)) })).map((l) => l.trim().split(' ')[0])
    expect(ids.slice(0, 2)).toEqual([`bi-${PO_PEDIDO_ABERTOS + 2}`, `bi-${PO_PEDIDO_ABERTOS + 1}`])
    expect(ids.filter((id) => !id.startsWith('bi-f'))).toHaveLength(PO_PEDIDO_ABERTOS)
    expect(ids.filter((id) => id.startsWith('bi-f'))).toHaveLength(PO_PEDIDO_ABERTOS_FORA)
  })

  it('sem cartão aberto, nada de seção — e a abertura não ganha a seção', () => {
    expect(pedido([card({ sourceStatus: 'completed' })])).not.toContain('CARTÕES ABERTOS:')
    expect(pedido([card()], { phase: 'open' })).not.toContain('CARTÕES ABERTOS:')
  })
})
