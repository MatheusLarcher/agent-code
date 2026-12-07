// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  BOARD_TURN_END_REASON,
  boardItemAwaitingBadge,
  boardItemStatus,
  type BoardConfig,
  type BoardItem,
  type ChatEvent
} from '../../shared/ipc'
import { SqliteRepository } from '../persistence/sqliteRepository'
import { Po } from '../po/po'
import { escreveuSempre } from '../po/poTestKit'
import { PO_DEFAULT_COMPLETE_REASON } from '../po/poCloseDefault'
import type { PoLogEntry } from '../po/poLog'
import { BoardService } from './boardService'

/**
 * Replays dos dois casos do plano contra o repositório SQLite DE VERDADE (SQL,
 * `po_at`, limpeza da camada `po_*` na ingestão), ligando quadro e PO na mesma
 * ordem do tee do index.ts. O modelo do PO é roteirizado.
 */

const CWD = process.cwd()
const CONV = 'conv-replay'
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function world(opts: { poEnabled?: boolean; ask?: (prompt: string) => Promise<string> } = {}) {
  const cache = await mkdtemp(join(tmpdir(), 'agent-code-resume-'))
  tempDirs.push(cache)
  const repository = new SqliteRepository(cache, join(cache, 'agent-code.db'), 'device-a')
  await repository.initialize()
  const log: PoLogEntry[] = []
  const config = (): BoardConfig => ({ requirePlan: true, po: { enabled: opts.poEnabled ?? true, model: 'claude-sonnet-5-5' } })
  // `po` é criado logo abaixo; a referência preguiçosa é a mesma do index.ts.
  const board = new BoardService({
    repository: () => repository,
    poSettled: (id): Promise<void> => po.settled(id),
    poWaitMs: 2_000
  })
  // Cada mensagem chega 61 s depois da anterior: fora do cooldown do PO, como
  // numa conversa real em que o usuário lê a resposta antes de responder.
  let clock = 1_000_000
  const po: Po = new Po({ gitStatus: escreveuSempre(),
    config,
    board,
    now: () => clock,
    ask: opts.ask ?? (async () => 'OK'),
    gateActive: async () => false,
    scheduleFlush: () => () => undefined,
    decisionLog: (entry) => log.push(entry)
  })
  const emit = (event: ChatEvent): void => {
    board.observe(CONV, CWD, event)
    po.observe(CONV, event)
  }
  const userSays = (text: string): Promise<void> => {
    clock += 61_000
    po.noteUserMessage(CONV, CWD, text)
    return board.resumeTurn(CONV, CWD)
  }
  const idle = async (): Promise<void> => {
    await board.settled(CONV)
    await po.settled(CONV)
    await board.turnClosed(CONV)
    await po.settled(CONV)
  }
  const cards = async (): Promise<BoardItem[]> => (await board.list(CWD, { conversationId: CONV })) ?? []
  return { emit, userSays, idle, cards, log }
}

const taskList = (status: 'pending' | 'in_progress' | 'completed', title = 'Investigar e corrigir perda de configurações'): ChatEvent => ({
  kind: 'task-list',
  items: [{ id: '1', content: title, status, activeForm: 'Investigando' }]
})
const reply = (text: string): ChatEvent => ({ kind: 'assistant-text', id: 'a', text, final: true })
const result: ChatEvent = { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 }

/** O fechamento roteirizado: PENDENTE no primeiro cartão do quadro — o agente
 *  disse que parou antes de entregar. A abertura responde OK. */
function pendingAsk(cards: () => Promise<BoardItem[]>, why: string) {
  return async (prompt: string): Promise<string> =>
    prompt.includes('AÇÕES DESTE TURNO') ? `PENDENTE ${(await cards())[0].id} | ${why}` : 'OK'
}

describe('replay no SQLite real — quadro + PO', () => {
  for (const poEnabled of [true, false]) {
    it(`caso 1 (PO ${poEnabled ? 'ligado, PENDENTE' : 'desligado'}): "pode fazer" promove na hora; selo aparece e some`, async () => {
      let cards: () => Promise<BoardItem[]> = async () => []
      const w = await world({ poEnabled, ask: pendingAsk(() => cards(), 'parou no diagnóstico; a correção espera o usuário') })
      cards = w.cards
      await w.userSays('investiga a perda de configurações')
      w.emit(taskList('in_progress'))
      w.emit(reply('Diagnóstico: a carga pula quando o banco está fora. Ainda não corrigi — posso corrigir?'))
      w.emit(result)
      await w.idle()

      let [card] = await w.cards()
      expect(card.poStatus).toBe('pending')
      // Sem VOCÊ do PO não há ação do usuário registrada: o selo é o neutro.
      expect(boardItemAwaitingBadge(card)?.label).toBe('Parado')

      await w.userSays('pode fazer')
      ;[card] = await w.cards()
      expect(card).toMatchObject({ poStatus: 'in_progress', poReason: 'o usuário retomou a conversa' })
      expect(boardItemAwaitingBadge(card)).toBeNull()
    })
  }

  it('caso 1 com o modelo do PO fora do ar: a promoção acontece igual e o diário registra a falha', async () => {
    const w = await world({
      ask: async () => {
        throw new Error('modelo indisponível')
      }
    })
    await w.userSays('investiga')
    w.emit(taskList('in_progress'))
    w.emit(result)
    await w.idle()
    await w.userSays('pode fazer')
    const [card] = await w.cards()
    expect(card.poStatus).toBe('in_progress')
    expect(w.log.some((entry) => entry.outcome === 'falha')).toBe(true)
  })


  /** A abertura cria o cartão da pesquisa; o fechamento responde `close`. */
  const researchAsk = (close: (cards: BoardItem[]) => string, cards: () => Promise<BoardItem[]>) =>
    async (prompt: string): Promise<string> =>
      prompt.includes('AÇÕES DESTE TURNO')
        ? close(await cards())
        : prompt.includes('QUADRO ATUAL:\n(vazio)')
          ? 'NOVA | Pesquisar opções de cadastro no sistema | pedido do usuário'
          : 'OK'



})
