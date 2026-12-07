// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SQLITE_MIGRATIONS, SQLITE_SCHEMA, SQLITE_SCHEMA_FULL } from './sqliteSchema'
import { SqliteRepository } from './sqliteRepository'

/** Migration 22 — o cartão de pedido: `checklist` e `usou` (JSON em texto). */

const base = { projectId: 'p1', projectCwd: 'C:/GitHub/agent-code', conversationId: 'conv-1' }

export async function withRepo(run: (repo: SqliteRepository) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'agent-code-board-pedido-'))
  try {
    const repo = new SqliteRepository(dir, join(dir, 'agent-code.db'), 'device-a')
    await repo.initialize()
    try {
      await run(repo)
    } finally {
      await repo.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

describe('SQLITE_MIGRATIONS — migration 22 (checklist e usou)', () => {
  it('migração 22 cria checklist e usou, fora do guarda de write()', () => {
    const m = SQLITE_MIGRATIONS.find((entry) => entry.version === 22)
    expect(m).toMatchObject({ name: 'sqlite-v2-board-pedido', writeGuardSql: '' })
    expect(m!.sql).toMatch(/ADD COLUMN checklist TEXT/i)
    expect(m!.sql).toMatch(/ADD COLUMN usou TEXT/i)
    expect(SQLITE_SCHEMA).not.toMatch(/\bchecklist\b/)
    expect(SQLITE_SCHEMA_FULL).toMatch(/ADD COLUMN usou/)
  })

  it('cartão antigo (sem as colunas preenchidas) lê sem checklist e sem usou', async () => {
    await withRepo(async (repo) => {
      const [item] = await repo.syncBoardItems({
        ...base,
        list: 'l1',
        items: [{ sourceId: 'l1:1', title: 'Passo', status: 'pending', activeForm: null, seq: 0 }]
      })
      expect(item.checklist ?? null).toBeNull()
      expect(item.usou ?? null).toBeNull()
    })
  })
})

describe('upsertBoardPedido e addBoardUso (SQLite)', () => {
  const passo = (id: string, status: 'pending' | 'in_progress' | 'completed') => ({ id, texto: `Passo ${id}`, status })

  it('cria cartão de pedido com checklist e status em andamento', async () => {
    await withRepo(async (repo) => {
      const card = await repo.upsertBoardPedido({ ...base, cardId: null, titulo: 'Tela de login', checklist: [passo('1', 'completed'), passo('2', 'pending')] })
      expect(card).toMatchObject({ origin: 'agent', sourceTitle: 'Tela de login', sourceStatus: 'in_progress', revision: 1 })
      expect(card.sourceId).toMatch(/^pedido:/)
      expect(card.checklist).toEqual([passo('1', 'completed'), passo('2', 'pending')])
      expect((await repo.listBoardItemEvents(card.id)).map((e) => e.kind)).toEqual(['created'])
    })
  })

  it('atualiza o mesmo cartão: checklist trocado, revision+1, concluído quando todos os itens concluídos', async () => {
    await withRepo(async (repo) => {
      const card = await repo.upsertBoardPedido({ ...base, cardId: null, titulo: 'Tela', checklist: [passo('1', 'pending')] })
      const next = await repo.upsertBoardPedido({ ...base, cardId: card.id, titulo: 'Tela', checklist: [passo('1', 'completed'), passo('2', 'completed')] })
      expect(next.id).toBe(card.id)
      expect(next.revision).toBe(2)
      expect(next.sourceStatus).toBe('completed')
      expect(next.checklist).toHaveLength(2)
      expect((await repo.listBoardItemEvents(card.id)).map((e) => e.kind)).toEqual(['created', 'status_changed'])
    })
  })

  it('addBoardUso une sem repetir', async () => {
    await withRepo(async (repo) => {
      const card = await repo.upsertBoardPedido({ ...base, cardId: null, titulo: 'Tela', checklist: [] })
      await repo.addBoardUso(card.id, { memorias: ['a'], skills: [] })
      await repo.addBoardUso(card.id, { memorias: ['a', 'b'], skills: ['x'] })
      expect((await repo.getBoardItem(card.id))?.usou).toEqual({ memorias: ['a', 'b'], skills: ['x'] })
    })
  })
})

describe('upsertBoardPedido — o agente volta a mandar', () => {
  it('quando o status do checklist muda, a camada do PO (status, motivo) sai; título e resumo ficam', async () => {
    await withRepo(async (repo) => {
      const p = (status: 'pending' | 'completed') => [{ id: '1', texto: 'Passo', status }]
      const card = await repo.upsertBoardPedido({ ...base, cardId: null, titulo: 'Tela', checklist: p('pending') })
      await repo.applyBoardPo({ id: card.id, poStatus: 'pending', poReason: 'esperando', poTitle: 'Tela de login', poNote: 'Resumo', actor: 'po' })
      const depois = await repo.upsertBoardPedido({ ...base, cardId: card.id, titulo: 'Tela', checklist: p('completed') })
      expect(depois).toMatchObject({ poStatus: null, poReason: null, poTitle: 'Tela de login', poNote: 'Resumo', sourceStatus: 'completed' })
    })
  })
})
