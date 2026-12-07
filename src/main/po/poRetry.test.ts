// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BoardConfig, BoardItem, ChatEvent } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { Po, PO_MAX_RETRIES, PO_RETRY_DELAY_MS } from './po'
import { escreveuSempre } from './poTestKit'
import { requeueTurn, restoreTaken, type PoTurnSnapshot } from './poQueue'

/**
 * A retentativa: uma análise que passou do cooldown e não chegou ao fim agenda
 * sozinha uma nova análise, em vez de deixar a evidência parada na fila até um
 * próximo turno que pode nunca chegar.
 */

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-1',
    projectId: 'p',
    projectCwd: 'C:/p',
    conversationId: 'conv-1',
    origin: 'agent',
    sourceId: '1',
    sourceTitle: 'add board table',
    sourceStatus: 'in_progress',
    activeForm: null,
    seq: 0,
    poTitle: null,
    poNote: null,
    poStatus: null,
    poReason: null,
    poAt: null,
    dismissedAt: null,
    revision: 1,
    createdAt: '',
    updatedAt: '',
    ...over
  }
}

const config = (): BoardConfig => ({ requirePlan: true, po: { enabled: true, model: 'claude-sonnet-5-5' } })

/** `down` desliga o quadro (list → null) sem trocar o dublê. */
function fakeBoard() {
  const control = { down: false }
  const board = {
    settled: vi.fn(async () => undefined),
    list: vi.fn(async () => (control.down ? null : [card()])),
    projectId: vi.fn(async () => 'p'),
    applyPo: vi.fn(async () => null),
    createPoItem: vi.fn(async () => null)
  } as unknown as BoardService & { applyPo: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn> }
  return { board, control }
}

const result: ChatEvent = { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 }
const toolUse = (name: string, input: unknown): ChatEvent => ({ kind: 'tool-use', id: `t-${name}`, name, input, parentToolUseId: null })
const isClose = (prompt: string): boolean => prompt.includes('AÇÕES DESTE TURNO')

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Mesmo padrão do po.test.ts: captura o que o PO agendou, sem esperar. */
function fakeScheduler() {
  const scheduled: { delayMs: number; fn: () => void; cancelled: boolean }[] = []
  const scheduleFlush = vi.fn((delayMs: number, fn: () => void) => {
    const entry = { delayMs, fn, cancelled: false }
    scheduled.push(entry)
    return () => {
      entry.cancelled = true
    }
  })
  const retries = () => scheduled.filter((entry) => entry.delayMs === PO_RETRY_DELAY_MS)
  return { scheduleFlush, scheduled, retries }
}

/** Um `ask` em que o FECHAMENTO falha enquanto `failing.close` for verdadeiro;
 *  a abertura sempre responde OK, para isolar a fila do fechamento. */
function flakyAsk(answer = 'CONCLUIR bi-1 | o arquivo foi escrito e o teste passou') {
  const failing = { close: true }
  const closes: string[] = []
  const ask = vi.fn(async (prompt: string) => {
    if (!isClose(prompt)) return 'OK'
    closes.push(prompt)
    if (failing.close) throw new Error('Claude indisponível')
    return answer
  })
  return { ask, failing, closes }
}


describe('Po — a volta para a fila respeita a ordem cronológica', () => {

  it('requeueTurn põe o turno no fim; restoreTaken põe o acumulado retirado na frente do que chegou depois', () => {
    const turn = (userText: string): PoTurnSnapshot => ({ userText, cwd: 'C:/p', calls: [{ tool: 'Edit', detail: userText }] })
    const queue = { texts: ['antigo'], calls: [{ tool: 'Edit', detail: 'antigo' }] }

    expect(requeueTurn(queue, turn('agora'))?.texts).toEqual(['antigo', 'agora'])
    expect(restoreTaken({ texts: ['chegou depois'], calls: [] }, queue, turn('agora'))?.texts).toEqual([
      'antigo',
      'agora',
      'chegou depois'
    ])
  })

  it('o turno vazio do flush/retentativa não deixa entrada vazia na fila', () => {
    const empty: PoTurnSnapshot = { userText: '', cwd: 'C:/p', calls: [] }
    const queue = { texts: ['antigo'], calls: [] }

    expect(requeueTurn(queue, empty)).toBe(queue)
    expect(requeueTurn(null, empty)).toBeNull()
    expect(restoreTaken(null, queue, empty)?.texts).toEqual(['antigo'])
    expect(restoreTaken(null, null, empty)).toBeNull()
  })
})
