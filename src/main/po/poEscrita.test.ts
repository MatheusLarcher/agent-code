// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BoardConfig, BoardItem, ChatEvent } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { Po } from './po'
import { turnoEscreveu } from './poEscrita'

describe('turnoEscreveu', () => {
  it('Edit conta', () => expect(turnoEscreveu(['Read', 'Edit'], null, null)).toBe(true))
  it('só Read e Grep não contam', () => expect(turnoEscreveu(['Read', 'Grep'], 'M a', 'M a')).toBe(false))
  it('git mudou conta mesmo sem ferramenta de escrita', () => expect(turnoEscreveu(['Bash'], '', 'M a.ts')).toBe(true))
  it('git null dos dois lados e sem escrita → false', () => expect(turnoEscreveu(['Bash'], null, null)).toBe(false))
})

const config = (): BoardConfig => ({ requirePlan: true, po: { enabled: true, model: 'claude-sonnet-5-5' } })
const result: ChatEvent = { kind: 'result', id: 'r', isError: false, text: 'feito', durationMs: 1 }
const interrompido: ChatEvent = { kind: 'result', id: 'r', isError: true, text: '', durationMs: 1 }
const tool = (name: string): ChatEvent => ({ kind: 'tool-use', id: `t-${name}`, name, input: { file_path: 'a.ts' }, parentToolUseId: null })
const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}

function mundo(gitStatus: (cwd: string) => Promise<string | null> = async () => null, cards: BoardItem[] | null = []) {
  const board = {
    settled: vi.fn(async () => undefined),
    list: vi.fn(async (_cwd: string, filtro?: { conversationId?: string }) =>
      cards === null ? null : cards.filter((c) => !filtro?.conversationId || c.conversationId === filtro.conversationId)
    ),
    projectId: vi.fn(async () => 'p'),
    applyPo: vi.fn(async () => null),
    createPoItem: vi.fn(async () => null)
  } as unknown as BoardService
  const ask = vi.fn(async () => 'OK')
  const gate = vi.fn(async () => true)
  const po = new Po({ config, board, ask, gateActive: gate, gitStatus })
  return { po, ask, gate }
}

describe('Po — só no fim de turno que escreveu', () => {
  it('mensagem do usuário não chama o modelo', async () => {
    const { po, ask } = mundo()
    po.noteUserMessage('c', 'C:/p', 'faz a tela')
    await flush()
    expect(ask).not.toHaveBeenCalled()
  })

  it('turno só de leitura não chama o PO', async () => {
    const { po, ask } = mundo()
    po.noteUserMessage('c', 'C:/p', 'o que tem no arquivo?')
    po.observe('c', tool('Read'))
    po.observe('c', result)
    await po.settled('c')
    expect(ask).not.toHaveBeenCalled()
  })

  it('turno com Edit chama o PO uma vez', async () => {
    const { po, ask } = mundo()
    po.noteUserMessage('c', 'C:/p', 'faz a tela')
    po.observe('c', tool('Edit'))
    po.observe('c', result)
    await po.settled('c')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('turno com git mudado (sem Edit) chama o PO', async () => {
    let estado = ''
    const { po, ask } = mundo(async () => estado)
    po.noteUserMessage('c', 'C:/p', 'roda o script')
    await flush()
    estado = ' M a.ts'
    po.observe('c', tool('Bash'))
    po.observe('c', result)
    await po.settled('c')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('turno interrompido depois de escrever não chama o PO', async () => {
    const { po, ask } = mundo()
    po.noteUserMessage('c', 'C:/p', 'faz a tela')
    po.observe('c', tool('Write'))
    po.observe('c', interrompido)
    await po.settled('c')
    expect(ask).not.toHaveBeenCalled()
  })

  it('o portão TypeSafe não é consultado', async () => {
    const { po, gate } = mundo()
    po.noteUserMessage('c', 'C:/p', 'faz a tela')
    po.observe('c', tool('Edit'))
    po.observe('c', result)
    await po.settled('c')
    expect(gate).not.toHaveBeenCalled()
  })
})

// O caso real (09/12/2026): o cartão ficou "FALTA: GRANT e deploy"; o usuário disse "pode fazer" e o
// agente fez tudo por Bash (banco, SSH, commit em OUTRO repositório). Sem Edit e com o git da pasta
// igual, o PO pulava o turno e o cartão nunca era concluído.
const cartao = (over: Partial<BoardItem>): BoardItem =>
  ({
    id: 'k1',
    conversationId: 'c',
    sourceTitle: 'Liberar o acesso e publicar',
    poTitle: null,
    poStatus: 'pending',
    sourceStatus: 'pending',
    dismissedAt: null,
    poUserAction: null,
    updatedAt: '2026-12-09T12:00:00.000Z',
    ...over
  }) as BoardItem

describe('Po — turno sem escrita com cartão aberto da conversa', () => {
  const turnoSoBash = async (cards: BoardItem[] | null): Promise<number> => {
    const { po, ask } = mundo(async () => ' M igual.ts', cards)
    po.noteUserMessage('c', 'C:/p', 'pode fazer')
    po.observe('c', tool('Bash'))
    po.observe('c', result)
    await po.settled('c')
    return ask.mock.calls.length
  }

  it('cartão "a fazer" com ação do usuário → chama o PO', async () => {
    expect(await turnoSoBash([cartao({ poUserAction: 'Autorizar o GRANT e o deploy' })])).toBe(1)
  })
  it('cartão "a fazer" sem ação do usuário (FALTA) → chama o PO', async () => {
    expect(await turnoSoBash([cartao({})])).toBe(1)
  })
  it('cartão "fazendo" → chama o PO', async () => {
    expect(await turnoSoBash([cartao({ poStatus: 'in_progress' })])).toBe(1)
  })
  it('cartão concluído → não chama', async () => {
    expect(await turnoSoBash([cartao({ poStatus: 'completed' })])).toBe(0)
  })
  it('cartão dispensado → não chama', async () => {
    expect(await turnoSoBash([cartao({ dismissedAt: '2026-12-09T00:00:00Z' })])).toBe(0)
  })
  it('cartão aberto só de OUTRA conversa → não chama', async () => {
    expect(await turnoSoBash([cartao({ conversationId: 'outra' })])).toBe(0)
  })
  it('quadro vazio → não chama', async () => {
    expect(await turnoSoBash([])).toBe(0)
  })
  it('quadro indisponível → não chama e não quebra', async () => {
    expect(await turnoSoBash(null)).toBe(0)
  })
})

describe('Po — o fechamento usa a instrução do pedido', () => {
  it('o prompt enviado tem a linha PEDIDO e não as regras antigas', async () => {
    const { po, ask } = mundo()
    po.noteUserMessage('c', 'C:/p', 'faz a tela')
    po.observe('c', tool('Edit'))
    po.observe('c', result)
    await po.settled('c')
    const prompt = String((ask.mock.calls[0] as unknown[])[0])
    expect(prompt).toMatch(/PEDIDO <id> \| <título> \| <resumo> \| CONCLUIDO/)
    expect(prompt).not.toMatch(/EM ANDAMENTO NO FIM DESTE TURNO/)
    expect(prompt.split('\n---\n')[0].length).toBeLessThanOrEqual(3000)
  })
})
