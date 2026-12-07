// @vitest-environment node
// O quadro com o cartão de pedido, num SQLite real: a lista de passos do agente
// vira o checklist de UM cartão (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md).
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { boardItemStatus, type ChatEvent, type TaskItem } from '../../shared/ipc'
import { SqliteRepository } from '../persistence/sqliteRepository'
import { BoardService, PEDIDO_NOVO_REASON } from './boardService'

const CWD = process.cwd()
const CONV = 'conv-pedido'
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))
})

const t = (id: string, content: string, status: TaskItem['status'] = 'pending'): TaskItem => ({ id, content, status, activeForm: '' })
const lista = (items: TaskItem[]): ChatEvent => ({ kind: 'task-list', items, list: 'l1' })

async function world() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-code-pedido-'))
  dirs.push(dir)
  const repository = new SqliteRepository(dir, join(dir, 'agent-code.db'), 'device-a')
  await repository.initialize()
  const board = new BoardService({ repository: () => repository, poEnabled: () => true, memoriesDir: () => 'C:/mem' })
  const cartoes = async () => (await board.list(CWD, { conversationId: CONV })) ?? []
  return { board, repository, cartoes }
}

describe('BoardService — cartão de pedido', () => {
  it('dois snapshots da mesma lista viram um cartão só, com o checklist do último', async () => {
    const { board, cartoes } = await world()
    void board.resumeTurn(CONV, CWD, 'Faz a tela de login\ncom validação')
    board.observe(CONV, CWD, lista([t('1', 'Criar formulário'), t('2', 'Validar')]))
    board.observe(CONV, CWD, lista([t('1', 'Criar formulário', 'completed'), t('2', 'Validar', 'in_progress')]))
    await board.settled(CONV)
    const cards = await cartoes()
    expect(cards).toHaveLength(1)
    expect(cards[0].sourceTitle).toBe('Faz a tela de login')
    expect(cards[0].checklist?.map((i) => i.status)).toEqual(['completed', 'in_progress'])
    expect(board.pedidoAberto(CONV)).toBe(cards[0].id)
  })

  it('lista nova abre outro cartão e o anterior não concluído fica pendente com o motivo', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, lista([t('1', 'Criar formulário', 'completed'), t('2', 'Validar')]))
    await board.settled(CONV)
    const [antigo] = await cartoes()
    board.observe(CONV, CWD, lista([t('1', 'Deploy na VPS')]))
    await board.settled(CONV)
    const cards = await cartoes()
    expect(cards).toHaveLength(2)
    const velho = cards.find((c) => c.id === antigo.id)!
    expect(boardItemStatus(velho)).toBe('pending')
    expect(velho.poReason).toBe(PEDIDO_NOVO_REASON)
    expect(board.pedidoAberto(CONV)).not.toBe(antigo.id)
  })

  it('cartão concluído de outra lista continua concluído', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, lista([t('1', 'Criar formulário', 'completed')]))
    await board.settled(CONV)
    const [feito] = await cartoes()
    board.observe(CONV, CWD, lista([t('7', 'Outra coisa')]))
    await board.settled(CONV)
    expect(boardItemStatus((await cartoes()).find((c) => c.id === feito.id)!)).toBe('completed')
  })

  it('lista vazia não cria cartão', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, lista([]))
    await board.settled(CONV)
    expect(await cartoes()).toHaveLength(0)
    expect(board.pedidoAberto(CONV)).toBeNull()
  })

  it('o fim do turno grava as memórias lidas e as skills usadas no cartão, sem repetir', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, lista([t('1', 'Criar formulário')]))
    const tool = (name: string, input: unknown): ChatEvent => ({ kind: 'tool-use', id: `t-${name}`, name, input, parentToolUseId: null })
    board.observe(CONV, CWD, tool('Read', { file_path: 'C:\\mem\\erp\\banco.md' }))
    board.observe(CONV, CWD, tool('Read', { file_path: 'C:/mem/erp/banco.md' }))
    board.observe(CONV, CWD, tool('Read', { file_path: 'C:/projeto/a.ts' }))
    board.observe(CONV, CWD, tool('Skill', { skill: 'superpowers:frontend-design' }))
    board.observe(CONV, CWD, { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 })
    await board.settled(CONV)
    await board.turnClosed(CONV)
    expect((await cartoes())[0].usou).toEqual({ memorias: ['erp/banco.md'], skills: ['frontend-design'] })
  })

  it('sem cartão de pedido, o uso não lança', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, { kind: 'tool-use', id: 't', name: 'Skill', input: { skill: 'x' }, parentToolUseId: null })
    board.observe(CONV, CWD, { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 })
    await board.turnClosed(CONV)
    expect(await cartoes()).toHaveLength(0)
  })

  it('lista do Planejador (passos com [id-da-etapa]) mantém um cartão por etapa, para o placar', async () => {
    const { board, cartoes } = await world()
    board.observe(CONV, CWD, lista([t('1', '[e1] Criar tabela'), t('2', '[e2] Tela de cadastro')]))
    await board.settled(CONV)
    const cards = await cartoes()
    expect(cards.map((c) => c.sourceTitle).sort()).toEqual(['[e1] Criar tabela', '[e2] Tela de cadastro'])
    expect(cards.every((c) => !c.checklist)).toBe(true)
  })

  it('fim de turno sem PO não apaga o motivo: recupera a última justificativa da linha do tempo', async () => {
    const { board, repository, cartoes } = await world()
    const card = await repository.createBoardPoItem({
      projectId: await board.projectId(CWD), projectCwd: CWD, conversationId: CONV, title: 'Refazer o cadastro', status: 'pending',
      reason: 'o turno terminou sem concluir esta tarefa'
    })
    await repository.applyBoardPo({ id: card.id, poReason: 'o turno terminou sem concluir esta tarefa — esperando o usuário decidir o escopo', eventNote: 'esperando o usuário decidir o escopo', actor: 'po' })
    await repository.applyBoardPo({ id: card.id, poStatus: 'in_progress', poReason: 'o usuário retomou a conversa', actor: 'system' })
    board.observe(CONV, CWD, { kind: 'result', id: 'r', isError: false, text: '', durationMs: 1 })
    await board.turnClosed(CONV)
    const depois = (await cartoes()).find((c) => c.id === card.id)!
    expect(depois.poReason).toBe('o turno terminou sem concluir esta tarefa — esperando o usuário decidir o escopo')
  })
})

