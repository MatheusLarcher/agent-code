// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BackgroundTask, BoardConfig, BoardItem, ChatEvent } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { Po } from './po'
import { escreveuSempre } from './poTestKit'

/**
 * O caso do "publica" (08/12): o turno termina com o build rodando em segundo
 * plano — o fechamento não pode concluir nada. Quando o build acaba, o CLI
 * acorda o agente e ele termina o trabalho SEM mensagem do usuário. Antes, o PO
 * já tinha fechado e ignorava essa continuação: o cartão ficava "a fazer".
 */

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-1', projectId: 'p', projectCwd: 'C:/p', conversationId: 'conv-1', origin: 'agent', sourceId: '1',
    sourceTitle: 'Publicar nova versão', sourceStatus: 'in_progress', activeForm: null, seq: 0, poTitle: null,
    poNote: null, poStatus: null, poReason: null, poAt: null, dismissedAt: null, revision: 1, createdAt: '', updatedAt: '',
    ...over
  }
}

function fakeBoard(cards: BoardItem[]) {
  return {
    settled: vi.fn(async () => undefined),
    list: vi.fn(async () => [...cards]),
    projectId: vi.fn(async () => 'p'),
    applyPo: vi.fn(async () => null),
    createPoItem: vi.fn(async () => null)
  } as unknown as BoardService
}

const config = (): BoardConfig => ({ requirePlan: true, po: { enabled: true, model: 'claude-sonnet-5-5' } })
const result = (id: string): ChatEvent => ({ kind: 'result', id, isError: false, text: '', durationMs: 1 })
const background = (tasks: BackgroundTask[]): ChatEvent => ({ kind: 'background-tasks', tasks })
const build: BackgroundTask = { id: 'bg-1', type: 'local_bash', description: 'Build e publicação' }
const text = (t: string): ChatEvent => ({ kind: 'assistant-text', id: `a-${t}`, text: t, final: true })
const tool = (name: string, parentToolUseId: string | null): ChatEvent => ({ kind: 'tool-use', id: `t-${name}`, name, input: {}, parentToolUseId })

function setup() {
  const board = fakeBoard([card()])
  const ask = vi.fn(async () => 'OK')
  let clock = Date.parse('2026-12-08T09:00:00Z')
  // Cada leitura avança uma hora: o cooldown entre fechamentos nunca segura o teste.
  const po = new Po({ gitStatus: escreveuSempre(), config, board, ask, now: () => (clock += 3_600_000) })
  // Sem rodada de abertura (o cartão do pedido nasce por código): toda consulta é um fechamento.
  const closes = (): string[] => ask.mock.calls.map((call) => (call as unknown[]).map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join('\n'))
  return { po, closes }
}

describe('PO — continuação depois de trabalho em segundo plano', () => {
  it('a resposta que recomeça sozinha ganha um fechamento próprio, já sem nada rodando', async () => {
    const { po, closes } = setup()
    po.noteUserMessage('conv-1', 'C:/p', 'publica')
    po.observe('conv-1', background([build]))
    po.observe('conv-1', text('Build rodando, aviso quando terminar.'))
    po.observe('conv-1', result('r1'))
    await po.settled('conv-1')
    expect(closes()).toHaveLength(1)
    expect(closes()[0]).not.toContain('publicada')

    // O build acaba e o CLI acorda o agente — sem mensagem do usuário.
    po.observe('conv-1', background([]))
    po.observe('conv-1', tool('PowerShell', null))
    po.observe('conv-1', text('release v0.1.248 publicada'))
    po.observe('conv-1', result('r2'))
    await po.settled('conv-1')

    expect(closes()).toHaveLength(2)
    expect(closes()[1]).toContain('release v0.1.248 publicada')
    // O pedido original continua sendo a referência do fechamento da continuação.
    expect(closes()[1]).toContain('publica')
    expect(closes()[1]).not.toContain('aviso quando terminar')
  })

  it('ação de subagente depois do fechamento não reabre: não é o agente principal voltando', async () => {
    const { po, closes } = setup()
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result('r1'))
    await po.settled('conv-1')
    po.observe('conv-1', tool('Read', 'task-1'))
    po.observe('conv-1', result('r2'))
    await po.settled('conv-1')
    expect(closes()).toHaveLength(1)
  })

  it('turno interrompido (erro) não reabre nada', async () => {
    const { po, closes } = setup()
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', { kind: 'result', id: 'r1', isError: true, text: '', durationMs: 1 })
    po.observe('conv-1', text('depois do erro'))
    po.observe('conv-1', result('r2'))
    await po.settled('conv-1')
    expect(closes()).toHaveLength(0)
  })
})
