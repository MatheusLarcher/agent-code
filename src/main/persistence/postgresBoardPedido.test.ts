// @vitest-environment node
// Integração real com PostgreSQL (AGENT_CODE_PG_INTEGRATION=1, como postgresBoardJustify.test.ts).
// Espelha sqliteBoardPedido.test.ts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'
import type { PostgresConnectionDraft } from '../../shared/ipc'
import { POSTGRES_DATABASE } from './bootstrapStore'
import { postgresClientConfig, provisionPostgres } from './postgresProvisioning'
import { PostgresRepository } from './postgresRepository'

const integration = process.env.AGENT_CODE_PG_INTEGRATION === '1'
const draft: PostgresConnectionDraft = {
  host: process.env.AGENT_CODE_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.AGENT_CODE_PG_PORT ?? 55432),
  user: 'postgres',
  password: process.env.AGENT_CODE_PG_PASSWORD ?? 'agent-code-test-password',
  maintenanceDatabase: 'postgres',
  tlsMode: 'disable',
  ca: ''
}
const base = { projectId: 'proj-pedido', projectCwd: 'C:/GitHub/agent-code', conversationId: 'conv-pedido' }
const passo = (id: string, status: 'pending' | 'in_progress' | 'completed') => ({ id, texto: `Passo ${id}`, status })

async function dropTarget(): Promise<void> {
  const client = new Client(postgresClientConfig(draft, draft.maintenanceDatabase))
  await client.connect()
  try {
    await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [POSTGRES_DATABASE])
    await client.query('DROP DATABASE IF EXISTS "agent-code"')
  } finally {
    await client.end()
  }
}

describe.runIf(integration).sequential('PostgresRepository — cartão de pedido', () => {
  let repo: PostgresRepository
  beforeEach(async () => {
    await dropTarget()
    const installationId = randomUUID()
    const provisioned = await provisionPostgres(draft, installationId, 'test')
    repo = new PostgresRepository(provisioned.pool, postgresClientConfig(draft, POSTGRES_DATABASE), installationId, 'test')
    await repo.initialize()
  })
  afterEach(async () => {
    await repo.close()
    await dropTarget()
  })

  it('cria, atualiza o checklist e une o usou', async () => {
    const card = await repo.upsertBoardPedido({ ...base, cardId: null, titulo: 'Tela', checklist: [passo('1', 'pending')] })
    expect(card).toMatchObject({ origin: 'agent', sourceTitle: 'Tela', sourceStatus: 'in_progress', checklist: [passo('1', 'pending')] })
    const next = await repo.upsertBoardPedido({ ...base, cardId: card.id, titulo: 'Tela', checklist: [passo('1', 'completed')] })
    expect(next).toMatchObject({ id: card.id, sourceStatus: 'completed', revision: 2 })
    await repo.addBoardUso(card.id, { memorias: ['a'], skills: [] })
    await repo.addBoardUso(card.id, { memorias: ['a', 'b'], skills: ['x'] })
    expect((await repo.getBoardItem(card.id))?.usou).toEqual({ memorias: ['a', 'b'], skills: ['x'] })
    expect((await repo.listBoardItemEvents(card.id)).map((e) => e.kind)).toEqual(['created', 'status_changed'])
  })
})
