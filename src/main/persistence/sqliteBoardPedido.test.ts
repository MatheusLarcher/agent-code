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
