// @vitest-environment node
// O gerador do backup contra um PostgreSQL de verdade: cluster descartável numa
// pasta temporária, migrações reais e o pg_dump/pg_restore embutidos (out/postgres).
// Ligado por AGENT_CODE_LOCAL_PG_BIN; sem ela, pulado.
//
//   AGENT_CODE_LOCAL_PG_BIN=out/postgres/bin npx vitest run src/main/backup/generator.live.test.ts
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client, escapeIdentifier } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PostgresConnectionDraft } from '../../shared/ipc'
import { pgToolEnv, runPgTool } from '../persistence/backup/pgTools'
import { BootstrapStore, POSTGRES_DATABASE } from '../persistence/bootstrapStore'
import { LocalPostgres, pgExe } from '../persistence/localPostgres'
import { postgresClientConfig, provisionPostgres } from '../persistence/postgresProvisioning'
import { PostgresRepository } from '../persistence/postgresRepository'
import { prepareConversation } from '../persistence/writeQueue/conversationPrepare'
import { generateBackup, type GeneratedArchive } from './generator'
import { fakeDeps, fakeInstallation } from './generatorTestKit'
import { DUMP_SUPPORT_TABLES, tablesOfArchive, type BackupArchive } from './inventory'
import { DATABASE_DUMP_PATH } from './manifest'
import { extractBackup } from './zipReader'

const binDir = process.env.AGENT_CODE_LOCAL_PG_BIN ? resolve(process.env.AGENT_CODE_LOCAL_PG_BIN) : ''
const secureStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value, 'utf8'),
  decryptString: (value: Buffer) => value.toString('utf8')
}
const PROJECT_ID = randomUUID()
const CWD = '/tmp/projeto-de-exemplo'

describe.skipIf(!binDir)('gerador do backup com PostgreSQL de verdade', () => {
  let root: string
  let server: LocalPostgres
  let draft: PostgresConnectionDraft
  let repo: PostgresRepository
  let sources: Awaited<ReturnType<typeof fakeInstallation>>
  let generated: GeneratedArchive[]
  /** As contagens tiradas do banco logo antes da geração (nada escreve no meio). */
  let liveCounts: Record<string, number>
  let publicTables: string[]

  const deps = (tempDir: string) =>
    fakeDeps(sources, tempDir, { database: async () => ({ draft }), binDir: () => binDir, dump: undefined })

  async function query<T extends object>(database: string, sql: string): Promise<T[]> {
    const client = new Client(postgresClientConfig(draft, database))
    await client.connect()
    try {
      return (await client.query<T>(sql)).rows
    } finally {
      await client.end()
    }
  }

  async function counts(database: string, tables: readonly string[]): Promise<Record<string, number>> {
    const out: Record<string, number> = {}
    for (const table of tables) {
      const [row] = await query<{ n: string }>(database, `SELECT count(*)::bigint AS n FROM public.${escapeIdentifier(table)}`)
      out[table] = Number(row.n)
    }
    return out
  }

  async function writeConversation(id: string, text: string): Promise<void> {
    const doc = { id, title: id, cwd: CWD, createdAt: 1, updatedAt: 2, projectId: PROJECT_ID, projectSignature: 'sig', messages: [{ kind: 'user', id: 'm1', text }] }
    await repo.writeConversation({ id, prepared: prepareConversation(doc, 'shared') })
  }

  async function writeMemory(body: string, expectedRevision: number): Promise<void> {
    await repo.writeMemoryEntry({ relPath: 'user/perfil.md', title: 'Perfil', hook: 'quem é', scope: 'user', body, status: 'active', expectedRevision })
  }

  const extracted = new Map<BackupArchive, Promise<string>>()
  /** O dump de um arquivo do backup, extraído (uma vez) para uma pasta temporária. */
  function dumpOf(archive: BackupArchive): Promise<string> {
    if (!extracted.has(archive)) {
      const out = join(root, `extraido-${archive}`)
      const file = generated.find((item) => item.archive === archive)!.file
      extracted.set(archive, extractBackup(file, out, { only: (item) => item.path === DATABASE_DUMP_PATH }).then(() => join(out, ...DATABASE_DUMP_PATH.split('/'))))
    }
    return extracted.get(archive)!
  }

  /** `pg_restore --list`: os nomes das tabelas com esquema (TABLE) e com dados (TABLE DATA). */
  function listDump(file: string): { schema: Set<string>; data: Set<string> } {
    const listing = execFileSync(pgExe(binDir, 'pg_restore'), ['--list', file], { encoding: 'utf8' })
    const schema = new Set<string>()
    const data = new Set<string>()
    for (const line of listing.split(/\r?\n/)) {
      const match = /^\d+; \d+ \d+ (TABLE DATA|TABLE) public (\S+) /.exec(line)
      if (match) (match[1] === 'TABLE' ? schema : data).add(match[2])
    }
    return { schema, data }
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'agent-code-gerador-live-'))
    const bootstrap = new BootstrapStore(join(root, 'userdata'), secureStorage)
    await bootstrap.saveLocalPort(46_632)
    server = new LocalPostgres(() => ({ binDir, dataDir: join(root, 'pgdata'), logFile: join(root, 'postgres.log') }))
    draft = await server.ensure(bootstrap)
    const installationId = randomUUID()
    const provisioned = await provisionPostgres(draft, installationId, 'test')
    repo = new PostgresRepository(provisioned.pool, postgresClientConfig(draft, POSTGRES_DATABASE), installationId, 'test')
    await repo.initialize()

    await writeConversation('c1', 'primeira')
    await writeConversation('c2', 'segunda')
    await repo.createBoardPoItem({ projectId: PROJECT_ID, projectCwd: CWD, conversationId: 'c1', title: 'cartão de exemplo', status: 'pending', reason: 'teste' })
    await writeMemory('Gosta de respostas curtas.', 0)

    sources = await fakeInstallation(join(root, 'instalacao'))
    publicTables = (
      await query<{ name: string }>(POSTGRES_DATABASE, "SELECT relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1")
    ).map((row) => row.name)
    liveCounts = await counts(POSTGRES_DATABASE, publicTables)
    generated = await generateBackup(deps(join(root, 'tmp-1')))
  }, 240_000)

  afterAll(async () => {
    await repo?.close().catch(() => undefined)
    await server?.stop().catch(() => undefined)
    if (root) await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }, 120_000)

  it('o banco de teste tem dados nas tabelas dos dois arquivos', () => {
    expect(liveCounts).toMatchObject({ conversations: 2, board_items: 1, memory_entries: 1 })
    expect(liveCounts.installations).toBeGreaterThan(0)
    expect(liveCounts.schema_migrations).toBeGreaterThan(0)
  })

  for (const archive of ['conversas', 'restante'] as const) {
    it(`${archive}: o dump tem o esquema inteiro e dados só das tabelas do arquivo + as de apoio`, async () => {
      const keep = new Set([...tablesOfArchive(archive), ...DUMP_SUPPORT_TABLES])
      const { schema, data } = listDump(await dumpOf(archive))
      expect([...schema].sort()).toEqual(publicTables)
      expect([...data].sort()).toEqual(publicTables.filter((table) => keep.has(table)))
      // As tabelas do OUTRO arquivo e o estado da instalação não vão com dados.
      const other = archive === 'conversas' ? 'memory_entries' : 'conversations'
      expect(data.has(other)).toBe(false)
      expect(data.has('change_log')).toBe(false)
    }, 120_000)

    it(`${archive}: contagens do manifesto = banco no snapshot = o que o dump restaura num banco vazio`, async () => {
      const manifest = generated.find((item) => item.archive === archive)!.manifest
      const tables = manifest.database!.tables
      const keep = new Set([...tablesOfArchive(archive), ...DUMP_SUPPORT_TABLES])
      expect(Object.keys(tables).sort()).toEqual(publicTables.filter((table) => keep.has(table)))
      for (const [table, n] of Object.entries(tables)) expect({ table, n }).toEqual({ table, n: liveCounts[table] })

      const target = `restaura_${archive}`
      await query(POSTGRES_DATABASE, `CREATE DATABASE ${target} TEMPLATE template0`)
      const tool = await pgToolEnv(draft)
      try {
        const result = await runPgTool(
          pgExe(binDir, 'pg_restore'),
          ['--no-owner', '--exit-on-error', '--single-transaction', `--dbname=${target}`, await dumpOf(archive)],
          tool.env
        )
        expect(result, result.stderr).toMatchObject({ code: 0 })
      } finally {
        await tool.dispose()
      }
      const restored = await counts(target, publicTables)
      for (const table of publicTables) expect({ table, n: restored[table] }).toEqual({ table, n: tables[table] ?? 0 })
    }, 120_000)
  }

  it('contentHash com o pg_dump real: igual sem mudança, muda só no arquivo cujo dado mudou', async () => {
    const hashes = (list: GeneratedArchive[]): Record<string, string> =>
      Object.fromEntries(list.map((item) => [item.archive, item.manifest.contentHash]))
    const again = await generateBackup(deps(join(root, 'tmp-2')))
    expect(hashes(again)).toEqual(hashes(generated))

    await writeMemory('Agora gosta de respostas longas.', 1)
    const changed = hashes(await generateBackup(deps(join(root, 'tmp-3'))))
    expect(changed.conversas).toBe(hashes(generated).conversas)
    expect(changed.restante).not.toBe(hashes(generated).restante)
  }, 240_000)
})
