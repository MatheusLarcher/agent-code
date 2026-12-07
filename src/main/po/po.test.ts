// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { BoardConfig, BoardItem, ChatEvent, PoProviderDiagnostic } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'
import { classifyClaudeObserverFailure } from '../observerQuery'
import type { BoardPoCreate } from '../persistence/types'
import { Po, type PoObserverRequest } from './po'
import { escreveuSempre } from './poTestKit'
import { PO_MAX_CALLS, PO_MAX_USER_CHARS, type PoPhase } from './poPrompt'

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'bi-1',
    projectId: 'p',
    projectCwd: 'C:/p',
    conversationId: 'conv-1',
    origin: 'agent',
    sourceId: '1',
    sourceTitle: 'add board table',
    sourceStatus: 'pending',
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

const config = (over: Partial<BoardConfig['po']> = {}): BoardConfig => ({
  requirePlan: true,
  po: { enabled: true, model: 'claude-sonnet-5-5', ...over }
})

/**
 * O dublê do quadro REFLETE o que o PO escreve nele.
 *
 * Um `list` que devolve sempre o mesmo array esconde justamente a corrida que
 * interessa aqui: as duas fases do mesmo turno consultando o modelo ao mesmo
 * tempo, cada uma julgando um quadro de antes da outra ter escrito.
 */
function fakeBoard(initial: BoardItem[], projectId = initial[0]?.projectId ?? 'p') {
  const cards = [...initial]
  return {
    settled: vi.fn(async () => undefined),
    // Cópia a cada chamada: quem listou antes continua com a lista de antes,
    // como acontece de verdade com o resultado de uma consulta.
    list: vi.fn(async () => [...cards]),
    projectId: vi.fn(async () => projectId),
    applyPo: vi.fn(async () => null),
    createPoItem: vi.fn(async (input: BoardPoCreate) => {
      // Como o repositório grava um cartão de origem `po`: título e status vão
      // para as colunas source_*, e o motivo para a camada do PO.
      const created = card({
        id: `bi-po-${cards.length + 1}`,
        origin: 'po',
        sourceId: null,
        sourceTitle: input.title,
        sourceStatus: input.status,
        poReason: input.reason,
        projectId: input.projectId,
        projectCwd: input.projectCwd,
        conversationId: input.conversationId
      })
      cards.push(created)
      return created
    })
  } as unknown as BoardService & {
    settled: ReturnType<typeof vi.fn>
    list: ReturnType<typeof vi.fn>
    projectId: ReturnType<typeof vi.fn>
    applyPo: ReturnType<typeof vi.fn>
    createPoItem: ReturnType<typeof vi.fn>
  }
}

const result: ChatEvent = { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 }
const toolUse = (name: string, input: unknown): ChatEvent => ({
  kind: 'tool-use',
  id: `t-${name}`,
  name,
  input,
  parentToolUseId: null
})

/** A fase se reconhece pelo digest: só o fechamento leva as AÇÕES do turno. */
const isClose = (prompt: string): boolean => prompt.includes('AÇÕES DESTE TURNO')

/** Um `ask` que responde diferente em cada rodada — é assim que o teste diz de
 *  qual das duas ele está falando. O silêncio (OK) é o padrão dos dois lados. */
function askPhases(answers: { open?: string; close?: string } = {}) {
  return vi.fn(async (prompt: string) => (isClose(prompt) ? answers.close ?? 'OK' : answers.open ?? 'OK'))
}

function prompts(ask: ReturnType<typeof askPhases>, phase: PoPhase): string[] {
  return ask.mock.calls.map((call) => String(call[0])).filter((prompt) => isClose(prompt) === (phase === 'close'))
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Um `scheduleFlush` injetado: captura o que o PO agendou em vez de esperar
 *  de verdade, no mesmo espírito do `now` manual — o teste dispara o `fn()`
 *  na hora que quiser, simulando "a janela do cooldown terminou". */
function fakeScheduler() {
  const scheduled: { delayMs: number; fn: () => void; cancelled: boolean }[] = []
  const scheduleFlush = vi.fn((delayMs: number, fn: () => void) => {
    const entry = { delayMs, fn, cancelled: false }
    scheduled.push(entry)
    return () => {
      entry.cancelled = true
    }
  })
  return { scheduleFlush, scheduled }
}


describe('Po — a corrida entre as duas fases do mesmo turno', () => {

  it('sem conseguir reler o quadro na hora de escrever, não cria — duplicar é pior', async () => {
    const board = fakeBoard([card()])
    let listed = 0
    // 1 = abertura, 2 = fechamento, 3 = a releitura do fechamento antes de criar.
    board.list.mockImplementation(async () => (++listed >= 3 ? null : [card()]))
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      ask: askPhases({ close: 'NOVA | Documentar o quadro | o agente disse que falta documentar' })
    })

    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await po.settled('conv-1')

    expect(board.createPoItem).not.toHaveBeenCalled()
  })
})

describe('Po — fechamento (a auditoria do turno)', () => {

  it('desligado DURANTE a consulta: o veredito que chega não escreve nada no quadro', async () => {
    const board = fakeBoard([card()])
    let enabled = true
    const ask = vi.fn(async (prompt: string) => {
      enabled = false // o usuário desligou o PO enquanto o modelo respondia
      return isClose(prompt) ? 'CONCLUIR bi-1 | o arquivo foi escrito' : 'NOVA | Outra | pedido novo'
    })
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config({ enabled }), board, ask })

    po.noteUserMessage('conv-1', 'C:/p', 'cria a tabela')
    po.observe('conv-1', result)
    await flush()

    expect(ask).toHaveBeenCalled()
    expect(board.applyPo).not.toHaveBeenCalled()
    expect(board.createPoItem).not.toHaveBeenCalled()
  })


  it('OK não escreve nada no quadro', async () => {
    const board = fakeBoard([card()])
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask: askPhases() })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(board.applyPo).not.toHaveBeenCalled()
    expect(board.createPoItem).not.toHaveBeenCalled()
  })


  it('não reconclui o que já está concluído', async () => {
    const board = fakeBoard([card({ sourceStatus: 'completed' })])
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask: askPhases({ close: 'CONCLUIR bi-1 | de novo' }) })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(board.applyPo).not.toHaveBeenCalled()
  })


  it('não recria o cartão que já existe, mesmo com acento e caixa diferentes', async () => {
    const board = fakeBoard([card({ sourceTitle: 'Corrigir a exportação de XML' })])
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      ask: askPhases({ close: 'FEITA | corrigir a EXPORTACAO de xml | já estava feito' })
    })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(board.createPoItem).not.toHaveBeenCalled()
  })



  it('turno que morreu em erro não é auditado', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases({ close: 'CONCLUIR bi-1 | x' })
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', { kind: 'error', id: 'e', text: 'caiu' })
    po.observe('conv-1', result)
    await flush()
    expect(prompts(ask, 'close')).toHaveLength(0)
    expect(board.applyPo).not.toHaveBeenCalled()
  })

  it('sem mensagem do usuário não roda (retomada de sessão, recuperação de turno)', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases()
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })
    po.observe('conv-1', result)
    await flush()
    expect(ask).not.toHaveBeenCalled()
  })

  it('espera a ingestão do snapshot antes de julgar', async () => {
    const board = fakeBoard([card()])
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask: askPhases() })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(board.settled).toHaveBeenCalledWith('conv-1')
  })
})

describe('Po — o quadro como fonte, e o silêncio como falha', () => {
  it('desligado na configuração não chama o modelo em nenhuma fase', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases()
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config({ enabled: false }), board, ask })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(ask).not.toHaveBeenCalled()
  })

  it('quadro INDISPONÍVEL (null) aborta — não dá para auditar o que não se conseguiu ler', async () => {
    const board = fakeBoard([card()])
    board.list.mockResolvedValue(null)
    const ask = askPhases()
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()
    expect(ask).not.toHaveBeenCalled()
    expect(board.createPoItem).not.toHaveBeenCalled()
  })

  it('sem identidade de projeto não há onde criar cartão', async () => {
    const board = fakeBoard([], '')
    const ask = askPhases({ open: 'NOVA | Qualquer coisa | x' })
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })
    po.noteUserMessage('conv-1', '', 'x')
    await flush()
    expect(ask).not.toHaveBeenCalled()
    expect(board.createPoItem).not.toHaveBeenCalled()
  })

  it('falha do modelo degrada em silêncio — o observador não derruba o observado', async () => {
    const board = fakeBoard([card()])
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      ask: vi.fn(async () => {
        throw new Error('rede caiu')
      })
    })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    expect(() => po.observe('conv-1', result)).not.toThrow()
    await flush()
    expect(board.applyPo).not.toHaveBeenCalled()
  })

  it('quadro que rejeita também degrada em silêncio, nas duas fases', async () => {
    const board = fakeBoard([card()])
    board.list.mockRejectedValue(new Error('banco fora do ar'))
    board.applyPo.mockRejectedValue(new Error('banco fora do ar'))
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask: askPhases({ close: 'CONCLUIR bi-1 | x' }) })

    expect(() => po.noteUserMessage('conv-1', 'C:/p', 'x')).not.toThrow()
    expect(() => po.observe('conv-1', result)).not.toThrow()
    await expect(po.settled('conv-1')).resolves.toBeUndefined()
  })


  it('dispose esquece a conversa', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases()
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.dispose('conv-1')
    po.observe('conv-1', result)
    await flush()
    expect(prompts(ask, 'close')).toHaveLength(0)
  })


})

describe('Po — settled', () => {
  it('sem análise em voo resolve na hora', async () => {
    const board = fakeBoard([card()])
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask: askPhases() })
    await expect(po.settled('conv-sem-nada')).resolves.toBeUndefined()
  })

})

describe('Po — failover Claude → Luna', () => {



  it('não troca para Luna por falha ambígua e não escreve no quadro', async () => {
    const board = fakeBoard([card()])
    const runLuna = vi.fn()
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      runClaude: async () => ({ provider: 'claude', state: 'failed' }),
      runLuna
    })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()

    expect(runLuna).not.toHaveBeenCalled()
    expect(board.applyPo).not.toHaveBeenCalled()
  })

  it('falha de Luna não persiste parcialmente e só emite diagnóstico seguro', async () => {
    const board = fakeBoard([card()])
    const diagnostics: unknown[] = []
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      runClaude: async () => ({ provider: 'claude', state: 'failed', reason: 'claude_auth' }),
      runLuna: async (_request, started) => {
        started()
        return { provider: 'gpt-luna', state: 'failed' }
      },
      diagnose: (event) => diagnostics.push(event)
    })
    po.noteUserMessage('conv-1', 'C:/p', 'x')
    po.observe('conv-1', result)
    await flush()

    expect(board.applyPo).not.toHaveBeenCalled()
    expect(board.createPoItem).not.toHaveBeenCalled()
    expect(diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ phase: 'gpt-luna-unavailable', actualProvider: 'gpt-luna', fallbackReason: 'claude_auth' })
    ]))
  })


})

describe('Po — evidência durável do registro de tarefas', () => {

  it('sem tarefa nenhuma no registro, a seção simplesmente não aparece', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases()
    const listConvTasks = vi.fn(async () => [])
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask, listConvTasks })

    po.noteUserMessage('conv-1', 'C:/p', 'termina a tabela do quadro')
    po.observe('conv-1', result)
    await flush()

    for (const prompt of [...prompts(ask, 'open'), ...prompts(ask, 'close')]) {
      expect(prompt).not.toContain('TAREFAS DO REGISTRO NESTA CONVERSA:')
    }
  })



  it('sem `listConvTasks` injetado, sem registro ativo, degrada em silêncio (produção sem taskRuntime configurado)', async () => {
    const board = fakeBoard([card()])
    const ask = askPhases()
    // Nenhum listConvTasks passado: cai no caminho padrão de produção, que
    // consulta taskLedger() — null neste ambiente de teste (nenhum
    // configureTaskRuntime chamado) — e devolve vazio sem lançar.
    const po = new Po({ gitStatus: escreveuSempre(), config: () => config(), board, ask })

    po.noteUserMessage('conv-1', 'C:/p', 'termina a tabela do quadro')
    po.observe('conv-1', result)
    await flush()

    for (const prompt of [...prompts(ask, 'open'), ...prompts(ask, 'close')]) {
      expect(prompt).not.toContain('TAREFAS DO REGISTRO NESTA CONVERSA:')
    }
  })
})

describe('Po — vínculo automático tarefa↔cartão quando o cartão entra em andamento', () => {

  it('não vincula quando não sobra candidata nenhuma (status fora da janela ou tarefa anterior à promoção)', async () => {
    const board = fakeBoard([card()])
    const linkableLedgerTasks = vi.fn(async () => [
      // Status fora da janela aceita (done não é running/pending/review).
      { id: 'task-done', status: 'done', createdAt: '2026-09-17T10:00:01.000Z' },
      // Criada ANTES da promoção do cartão: não pode ser o mesmo trabalho.
      { id: 'task-antiga', status: 'running', createdAt: '2026-09-17T09:59:00.000Z' }
    ])
    const linkedBoardItemsFor = vi.fn(async () => new Map<string, string>())
    const linkTaskToBoardItem = vi.fn(async () => undefined)
    const po = new Po({ gitStatus: escreveuSempre(),
      config: () => config(),
      board,
      ask: askPhases({ open: 'ANDAMENTO bi-1 | o pedido é exatamente este cartão' }),
      now: () => Date.parse('2026-09-17T10:00:00.000Z'),
      linkableLedgerTasks,
      linkedBoardItemsFor,
      linkTaskToBoardItem
    })

    po.noteUserMessage('conv-1', 'C:/p', 'termina a tabela do quadro')
    await flush()

    expect(linkedBoardItemsFor).not.toHaveBeenCalled()
    expect(linkTaskToBoardItem).not.toHaveBeenCalled()
  })





})

