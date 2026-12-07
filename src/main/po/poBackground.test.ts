// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BackgroundTask, BoardConfig, BoardItem, ChatEvent } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { Po } from './po'
import { escreveuSempre } from './poTestKit'
import {
  buildPoDigest,
  PO_MAX_BACKGROUND_LINE_CHARS,
  PO_MAX_BACKGROUND_TASKS,
  PO_MAX_DIGEST_CHARS,
  PO_SYSTEM_PROMPT_CLOSE
} from './poPrompt'

/**
 * O PO diante do trabalho DELEGADO: o turno do agente principal acabou, mas um
 * subagente (ou um Bash) continua rodando em segundo plano. O digest do
 * fechamento tem que dizer isso, e a regra tem que segurar o CONCLUIR — o
 * trabalho do cartão está acontecendo, não terminou nem foi abandonado.
 */

const LABEL = 'TRABALHO EM SEGUNDO PLANO AINDA RODANDO:'

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-1',
    projectId: 'p',
    projectCwd: 'C:/p',
    conversationId: 'conv-1',
    origin: 'agent',
    sourceId: '1',
    sourceTitle: 'Exportação de XML',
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

function fakeBoard(cards: BoardItem[]) {
  return {
    settled: vi.fn(async () => undefined),
    list: vi.fn(async () => [...cards]),
    projectId: vi.fn(async () => 'p'),
    applyPo: vi.fn(async () => null),
    createPoItem: vi.fn(async () => null)
  } as unknown as BoardService
}

const result: ChatEvent = { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 }
const subagente: BackgroundTask = { id: 'bg-1', type: 'local_agent', description: 'Implementar a exportação de XML' }
const background = (tasks: BackgroundTask[]): ChatEvent => ({ kind: 'background-tasks', tasks })

const isClose = (prompt: string): boolean => prompt.includes('AÇÕES DESTE TURNO')
function closes(ask: ReturnType<typeof vi.fn>): string[] {
  return ask.mock.calls.map((call) => String(call[0])).filter(isClose)
}

function section(digest: string): string {
  return digest.split(`${LABEL}\n`)[1]?.split('\n\n')[0] ?? ''
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}


describe('digest — seção de trabalho em segundo plano', () => {
  it('só aparece no fechamento — na abertura o turno ainda não aconteceu', () => {
    const open = buildPoDigest({ phase: 'open', userText: 'x', cards: [], calls: [], background: ['subagente'] })
    expect(open).not.toContain(LABEL)
    const close = buildPoDigest({ phase: 'close', userText: 'x', cards: [], calls: [], background: ['subagente'] })
    expect(section(close)).toBe('- subagente')
  })

  it('sem tarefa, sem seção: o digest fica exatamente como era', () => {
    const base = { phase: 'close' as const, userText: 'x', cards: [], calls: [] }
    expect(buildPoDigest({ ...base, background: [] })).toBe(buildPoDigest(base))
    expect(buildPoDigest({ ...base, background: ['   '] })).toBe(buildPoDigest(base))
  })

  it('tem teto de tarefas e de linha, e o pior caso cabe em PO_MAX_DIGEST_CHARS', () => {
    const digest = buildPoDigest({
      phase: 'close',
      userText: 'x',
      cards: [],
      calls: [],
      background: Array.from({ length: PO_MAX_BACKGROUND_TASKS + 4 }, (_, i) => `tarefa-${i} ${'d'.repeat(500)}`)
    })
    const lines = section(digest).split('\n')
    expect(lines).toHaveLength(PO_MAX_BACKGROUND_TASKS)
    expect(lines[0].startsWith('- tarefa-0 ddd')).toBe(true)
    expect(lines.every((line) => line.length === 2 + PO_MAX_BACKGROUND_LINE_CHARS)).toBe(true)
    expect(digest.length).toBeLessThanOrEqual(PO_MAX_DIGEST_CHARS)
  })
})

describe('prompt de fechamento — o card delegado continua em andamento', () => {
  it('manda não CONCLUIR sem prova de término o trabalho que está com um subagente rodando', () => {
    expect(PO_SYSTEM_PROMPT_CLOSE).toContain('TRABALHO EM SEGUNDO PLANO AINDA RODANDO')
    expect(PO_SYSTEM_PROMPT_CLOSE).toMatch(/continua EM ANDAMENTO/)
    expect(PO_SYSTEM_PROMPT_CLOSE).toMatch(/não use CONCLUIR[^.]*sem prova de término/i)
  })
})
