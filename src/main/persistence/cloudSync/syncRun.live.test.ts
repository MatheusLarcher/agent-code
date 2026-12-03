// @vitest-environment node
// Integração real da sincronização local ↔ nuvem: dois bancos num PostgreSQL
// descartável, com as migrations do app. Ligada por AGENT_CODE_PG_INTEGRATION=1
// (mesmas variáveis dos outros *.live.test.ts).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { Client, Pool } from 'pg'
import { applyPostgresMigrations } from '../postgresMigrations'
import { ensureSyncSchema, syncOnce } from './syncRun'

const integration = process.env.AGENT_CODE_PG_INTEGRATION === '1'
const server = {
  host: process.env.AGENT_CODE_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.AGENT_CODE_PG_PORT ?? 55432),
  user: process.env.AGENT_CODE_PG_USER ?? 'postgres',
  password: process.env.AGENT_CODE_PG_PASSWORD ?? 'agent-code-test-password'
}

const install = randomUUID()
const dbs = [`sync_a_${process.pid}`, `sync_b_${process.pid}`]
let a: Pool
let b: Pool

async function conversation(pool: Pool, id: string, title: string): Promise<void> {
  await pool.query(
    `INSERT INTO conversations(conversation_id, payload, revision, content_hash, updated_by)
     VALUES($1, $2, 1, 'h', $3)
     ON CONFLICT (conversation_id) DO UPDATE SET payload = EXCLUDED.payload, revision = conversations.revision + 1,
       updated_at = clock_timestamp()`,
    [id, JSON.stringify({ title, list: [1, 2] }), install]
  )
}

const titles = async (pool: Pool): Promise<string[]> =>
  (await pool.query<{ t: string }>(`SELECT payload->>'title' AS t FROM conversations ORDER BY 1`)).rows.map((r) => r.t)

describe.skipIf(!integration)('sincronização local ↔ nuvem (PostgreSQL real)', () => {
  beforeAll(async () => {
    const admin = new Client({ ...server, database: 'postgres' })
    await admin.connect()
    for (const db of dbs) {
      await admin.query(`DROP DATABASE IF EXISTS ${db}`)
      await admin.query(`CREATE DATABASE ${db}`)
    }
    await admin.end()
    ;[a, b] = dbs.map((database) => new Pool({ ...server, database, max: 3 }))
    for (const pool of [a, b]) {
      const client = await pool.connect()
      await applyPostgresMigrations(client, install, 'test')
      client.release()
      await pool.query(`INSERT INTO installations(installation_id, app_version) VALUES($1, 'test')`, [install])
    }
    await ensureSyncSchema(a, b)
  })

  afterAll(async () => {
    await Promise.all([a?.end(), b?.end()])
    const admin = new Client({ ...server, database: 'postgres' })
    await admin.connect()
    for (const db of dbs) await admin.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`)
    await admin.end()
  })

  it('junta o que cada lado tem e a segunda rodada não mexe em nada', async () => {
    await conversation(a, 'c1', 'do local')
    await conversation(b, 'c2', 'da nuvem')
    const first = await syncOnce(a, b)
    // Recebidos inclui a linha de installations (o last_seen_at difere entre os bancos).
    expect(first).toMatchObject({ enviados: 1, recebidos: 2, falhas: 0 })
    expect(await titles(a)).toEqual(['da nuvem', 'do local'])
    expect(await titles(b)).toEqual(['da nuvem', 'do local'])
    // O payload jsonb (com lista) chega igual.
    const payload = (await b.query(`SELECT payload FROM conversations WHERE conversation_id = 'c1'`)).rows[0].payload
    expect(payload).toEqual({ title: 'do local', list: [1, 2] })
    expect(await syncOnce(a, b)).toMatchObject({ enviados: 0, recebidos: 0, apagados: 0 })
  })

  it('a edição mais nova vence e a revisão do app não anda para trás', async () => {
    await conversation(a, 'c1', 'local 2')
    await conversation(a, 'c1', 'local 3')
    await conversation(b, 'c1', 'nuvem depois')
    await syncOnce(a, b)
    const row = (await a.query(`SELECT payload->>'title' AS t, revision FROM conversations WHERE conversation_id = 'c1'`)).rows[0]
    expect(row.t).toBe('nuvem depois')
    expect(Number(row.revision)).toBeGreaterThan(3)
  })

  it('sessão do agente e eventos (com ordinal de sequência) atravessam', async () => {
    await a.query(`INSERT INTO sdk_sessions(conversation_id, session_id, mtime_ms, sdk_version) VALUES('c1', 's1', 1000, 'x')`)
    for (let i = 0; i < 3; i += 1) {
      await a.query(
        `INSERT INTO sdk_session_entries(conversation_id, session_id, sequence, entry_uuid, entry, content_hash)
         VALUES('c1', 's1', $1, $2, $3, 'h')`,
        [i, randomUUID(), JSON.stringify({ type: 'user', n: i })]
      )
    }
    await a.query(`INSERT INTO tasks(id, project_cwd, title, goal, status) VALUES('t1', 'C:/p', 'T', 'G', 'pending')`)
    await b.query(`INSERT INTO tasks(id, project_cwd, title, goal, status) VALUES('t0', 'C:/p', 'T0', 'G', 'pending')`)
    await b.query(`INSERT INTO task_events(id, task_id, kind) VALUES('e-b', 't0', 'created')`)
    await a.query(`INSERT INTO task_events(id, task_id, kind) VALUES('e-a', 't1', 'created')`)
    const counts = await syncOnce(a, b)
    expect(counts.falhas).toBe(0)
    expect(Number((await b.query(`SELECT count(*) FROM sdk_session_entries WHERE session_id = 's1'`)).rows[0].count)).toBe(3)
    expect((await a.query(`SELECT id FROM task_events ORDER BY id`)).rows.map((r) => r.id)).toEqual(['e-a', 'e-b'])
  })

  it('apagado de um lado some do outro e não volta', async () => {
    await a.query(`DELETE FROM sdk_session_entries WHERE session_id = 's1' AND sequence = 2`)
    await syncOnce(a, b)
    expect(Number((await b.query(`SELECT count(*) FROM sdk_session_entries WHERE session_id = 's1'`)).rows[0].count)).toBe(2)
    await syncOnce(a, b)
    expect(Number((await a.query(`SELECT count(*) FROM sdk_session_entries WHERE session_id = 's1'`)).rows[0].count)).toBe(2)
    expect(await syncOnce(a, b)).toMatchObject({ enviados: 0, recebidos: 0, apagados: 0 })
  })

  it('mesma memória criada nos dois lados: fica a mais nova, a antiga é aposentada e nada trava', async () => {
    const mem = (pool: Pool, id: string, corpo: string) =>
      pool.query(
        `INSERT INTO memory_entries(id, rel_path, title, hook, scope, body, body_hash, status) VALUES($1, 'proj/regra.md', 'Regra', 'h', 'project', $2, 'x', 'active')`,
        [id, corpo]
      )
    await mem(a, 'm-velha', 'versão antiga')
    await mem(b, 'm-nova', 'versão nova')
    const r = await syncOnce(a, b)
    expect(r.falhas).toBe(0)
    for (const pool of [a, b]) {
      const rows = (await pool.query(`SELECT id, rel_path, status FROM memory_entries ORDER BY id`)).rows
      expect(rows).toEqual([
        { id: 'm-nova', rel_path: 'proj/regra.md', status: 'active' },
        { id: 'm-velha', rel_path: 'retiradas-sync/m-velha.md', status: 'retired' }
      ])
    }
    expect(await syncOnce(a, b)).toMatchObject({ enviados: 0, recebidos: 0, apagados: 0, falhas: 0 })
  })
})
