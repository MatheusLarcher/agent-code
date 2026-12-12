// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BoardItem } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { applyPoPedidoVerdict, parsePoPedido, PO_PEDIDO_ENTREGUE_REASON } from './poPedidoVerdict'

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-pedido-1', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'agent', sourceId: 'pedido:1',
    sourceTitle: 'faz a tela', sourceStatus: 'in_progress', activeForm: null, seq: 0, poTitle: null, poNote: null,
    poStatus: null, poReason: null, poAt: null, dismissedAt: null, revision: 1, createdAt: '', updatedAt: '', ...over
  }
}

function deps() {
  return {
    board: {
      list: vi.fn(async () => []),
      applyPo: vi.fn(async () => null),
      createPoItem: vi.fn(async () => card({ id: 'bi-po-novo' }))
    } as unknown as Pick<BoardService, 'list' | 'applyPo' | 'createPoItem'> & Record<'applyPo' | 'createPoItem', ReturnType<typeof vi.fn>>,
    authorize: vi.fn(async () => undefined),
    queueRoutine: vi.fn(async () => undefined)
  }
}
const target = { convId: 'c', cwd: 'C:/p', projectId: 'p', phase: 'close' as const, startedAt: 0 }
const progress = () => ({ applied: 0, touched: [] as string[] })

describe('parsePoPedido', () => {
  it('PEDIDO … CONCLUIDO', () => {
    expect(parsePoPedido('PEDIDO bi-pedido-1 | Tela de login | Formulário pronto | CONCLUIDO')).toEqual([
      { id: 'bi-pedido-1', titulo: 'Tela de login', resumo: 'Formulário pronto', concluido: true, falta: null }
    ])
  })

  it('PEDIDO … FALTA: x', () => {
    expect(parsePoPedido('PEDIDO bi-pedido-1 | Tela | Resumo | FALTA: testar no celular')[0]).toMatchObject({ concluido: false, falta: 'testar no celular' })
  })

  it('PEDIDO NOVO tem id null; NOVA e TITULO antigos são ignorados', () => {
    expect(parsePoPedido('NOVA | Algo | motivo\nTITULO bi-1 | x | y\nPEDIDO NOVO | Deploy | Subiu | CONCLUIDO')).toEqual([
      { id: null, titulo: 'Deploy', resumo: 'Subiu', concluido: true, falta: null }
    ])
  })

  it('linha sem desfecho válido é ignorada', () => {
    expect(parsePoPedido('PEDIDO bi-1 | Tela | Resumo | TALVEZ')).toEqual([])
  })
})

describe('applyPoPedidoVerdict', () => {
  it('conclui o cartão do pedido com título e resumo', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-pedido-1 | Tela de login | Pronto | CONCLUIDO', [card()], progress())
    expect(d.board.applyPo).toHaveBeenCalledWith({
      id: 'bi-pedido-1', poTitle: 'Tela de login', poNote: 'Pronto', poStatus: 'completed', poReason: PO_PEDIDO_ENTREGUE_REASON, userAction: null
    })
  })

  it('FALTA deixa o cartão a fazer com o que falta', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-pedido-1 | Tela | Resumo | FALTA: testar no celular', [card()], progress())
    expect(d.board.applyPo).toHaveBeenCalledWith(expect.objectContaining({ poStatus: 'pending', poReason: 'testar no celular' }))
  })

  it('PEDIDO NOVO cria o cartão', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO NOVO | Deploy | Subiu | CONCLUIDO', [], progress())
    expect(d.board.createPoItem).toHaveBeenCalledWith(expect.objectContaining({ title: 'Deploy', status: 'completed', note: 'Subiu', conversationId: 'c' }))
  })

  it('id de outra conversa é ignorado sem lançar', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-x | Tela | R | CONCLUIDO', [card({ id: 'bi-x', conversationId: 'outra' })], progress())
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-nao-existe | Tela | R | CONCLUIDO', [], progress())
    expect(d.board.applyPo).not.toHaveBeenCalled()
    expect(d.board.createPoItem).not.toHaveBeenCalled()
  })

  it('a linha do turno e a de outro cartão aberto que ele resolveu valem as duas', async () => {
    const d = deps()
    const aberto = card({ id: 'bi-po-9', origin: 'po', sourceId: null, sourceStatus: 'pending', poReason: 'atualização em andamento' })
    const p = progress()
    await applyPoPedidoVerdict(
      d, target,
      'PEDIDO NOVO | Instalar o vodka | Instalado e aberto | CONCLUIDO\nPEDIDO bi-po-9 | Atualizar o port | Port na última versão | CONCLUIDO',
      [aberto], p
    )
    expect(d.board.createPoItem).toHaveBeenCalledTimes(1)
    expect(d.board.applyPo).toHaveBeenCalledWith(expect.objectContaining({ id: 'bi-po-9', poStatus: 'completed', poReason: PO_PEDIDO_ENTREGUE_REASON }))
    expect(p.applied).toBe(2)
  })

  it('cartão "a fazer" de outra conversa: CONCLUIDO vale, sem renomear; FALTA não mexe nele', async () => {
    const d = deps()
    const fora = card({ id: 'bi-fora', conversationId: 'outra', sourceStatus: 'pending' })
    const alvo = { ...target, foreign: new Set(['bi-fora']) }
    await applyPoPedidoVerdict(d, alvo, 'PEDIDO bi-fora | Outro nome | R | FALTA: algo', [fora], progress())
    expect(d.board.applyPo).not.toHaveBeenCalled()
    await applyPoPedidoVerdict(d, alvo, 'PEDIDO bi-fora | Outro nome | R | CONCLUIDO', [fora], progress())
    expect(d.board.applyPo).toHaveBeenCalledTimes(1)
    expect(d.board.applyPo).toHaveBeenCalledWith({ id: 'bi-fora', poStatus: 'completed', poReason: PO_PEDIDO_ENTREGUE_REASON })
    expect(d.queueRoutine).not.toHaveBeenCalled()
  })

  it('AUTORIZAR continua funcionando', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-pedido-1 | T | R | CONCLUIDO\nAUTORIZAR | commit+push | sempre', [card()], progress())
    expect(d.authorize).toHaveBeenCalledWith('c', { kind: 'autorizar', push: true, scope: 'sempre' })
  })

  it('pedido concluído com autorização e mudanças sem commit vira rotina de commit', async () => {
    const d = deps()
    const auth = { push: true } as unknown as NonNullable<Parameters<typeof applyPoPedidoVerdict>[1]['authorization']>
    await applyPoPedidoVerdict(d, { ...target, authorization: auth, gitDirty: true }, 'PEDIDO bi-pedido-1 | Tela | R | CONCLUIDO', [card()], progress())
    expect(d.queueRoutine).toHaveBeenCalledWith('c', { title: 'Tela', push: true, cwd: 'C:/p', projectId: 'p' })
  })

  it('sem mudanças no git, nenhuma rotina', async () => {
    const d = deps()
    const auth = { push: false } as unknown as NonNullable<Parameters<typeof applyPoPedidoVerdict>[1]['authorization']>
    await applyPoPedidoVerdict(d, { ...target, authorization: auth, gitDirty: false }, 'PEDIDO bi-pedido-1 | Tela | R | CONCLUIDO', [card()], progress())
    expect(d.queueRoutine).not.toHaveBeenCalled()
  })

  it('FALTA com VOCÊ grava a ação do usuário (Aguardando você com recomendação)', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-pedido-1 | Deploy | Pronto para subir | FALTA: autorizar o deploy | VOCÊ: Autorizar o deploy na VPS', [card()], progress())
    expect(d.board.applyPo).toHaveBeenCalledWith(expect.objectContaining({ poStatus: 'pending', poReason: 'autorizar o deploy', userAction: 'Autorizar o deploy na VPS' }))
  })

  it('FALTA sem VOCÊ limpa a ação antiga (o cartão espera o agente)', async () => {
    const d = deps()
    await applyPoPedidoVerdict(d, target, 'PEDIDO bi-pedido-1 | Tela | R | FALTA: testar no celular', [card()], progress())
    expect(d.board.applyPo).toHaveBeenCalledWith(expect.objectContaining({ userAction: null }))
  })
})

