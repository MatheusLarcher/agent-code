import { createHash } from 'node:crypto'
import { Client, escapeIdentifier } from 'pg'
import type { PostgresConnectionDraft } from '../../shared/ipc'
import { POSTGRES_DATABASE } from '../persistence/bootstrapStore'
import { PG_DUMP_LOCK_WAIT_MS, runPgTool, runPgToolChecked, type PgToolRunner } from '../persistence/backup/pgTools'
import { postgresClientConfig, typedPostgresError } from '../persistence/postgresProvisioning'
import { hashDumpContent } from './dumpContentHash'
import { BackupError } from './errors'
import { DUMP_SUPPORT_TABLES, classifyTable, tablesOfArchive, type BackupArchive } from './inventory'
import { stableJson } from './manifest'

/**
 * O dump do banco de UM arquivo de backup: o esquema inteiro (para o arquivo
 * restaurar sozinho num banco vazio) e os dados só das tabelas daquele arquivo,
 * mais as tabelas de apoio. Mesmo padrão do backup do banco
 * (persistence/backup/databaseBackups.ts): as contagens e o pg_dump saem do
 * MESMO snapshot, num processo separado.
 */

export interface ArchiveDump {
  serverVersion: string | null
  /** Maior versão em `schema_migrations`. */
  schemaVersion: number
  /** Linhas por tabela, só das que foram com dados. */
  tables: Record<string, number>
  /** Hash do conteúdo (dumpContentHash.ts) + contagens das tabelas do arquivo + versão do esquema. */
  contentHash: string
  avisos: string[]
}

export interface ArchiveDumpRequest {
  draft: PostgresConnectionDraft
  binDir: string
  archive: BackupArchive
  /** Onde o pg_dump grava (disco local). */
  file: string
  signal?: AbortSignal
  run?: PgToolRunner
}

export type ArchiveDumper = (request: ArchiveDumpRequest) => Promise<ArchiveDump>

/** Uma tabela ('r'/'p') ou sequência ('S') do esquema public; `owner` = a tabela dona da sequência. */
export interface PublicRelation {
  name: string
  kind: string
  owner: string | null
}

export interface DumpPlan {
  /** Tabelas que vão com dados, na ordem do banco. */
  withData: string[]
  /** Tabelas e sequências cujo dado NÃO vai (`--exclude-table-data`). */
  exclude: string[]
  avisos: string[]
}

/**
 * Decide, pelo que existe DE VERDADE no banco, o que vai com dados. Tabela que
 * o inventário não conhece fica sem dados e vira aviso: melhor faltar no
 * arquivo do que levar para o arquivo errado. A sequência segue a tabela dona —
 * sem isso, restaurar um arquivo mexeria no contador das tabelas do outro.
 */
export function planDump(archive: BackupArchive, relations: readonly PublicRelation[]): DumpPlan {
  const keep = new Set([...tablesOfArchive(archive), ...DUMP_SUPPORT_TABLES])
  const plan: DumpPlan = { withData: [], exclude: [], avisos: [] }
  for (const relation of relations) {
    if (relation.kind === 'S') {
      if (relation.owner !== null && !keep.has(relation.owner)) plan.exclude.push(relation.name)
    } else if (keep.has(relation.name)) {
      plan.withData.push(relation.name)
    } else {
      plan.exclude.push(relation.name)
      if (classifyTable(relation.name) === null) {
        plan.avisos.push(`A tabela "${relation.name}" do banco não é conhecida por esta versão do app e foi sem os dados.`)
      }
    }
  }
  return plan
}

/** O padrão do pg_dump para um nome: entre aspas quando não é um identificador simples. */
const tablePattern = (name: string): string =>
  `public.${/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`}`

export function archiveDumpArgs(file: string, snapshot: string, exclude: readonly string[]): string[] {
  return [
    '--format=custom',
    '--no-password',
    `--lock-wait-timeout=${PG_DUMP_LOCK_WAIT_MS}`,
    `--snapshot=${snapshot}`,
    ...exclude.map((name) => `--exclude-table-data=${tablePattern(name)}`),
    `--file=${file}`,
    POSTGRES_DATABASE
  ]
}

const RELATIONS_SQL = `
SELECT c.relname AS name, c.relkind::text AS kind, owner.relname AS owner
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_depend d
    ON c.relkind = 'S' AND d.classid = 'pg_class'::regclass AND d.objid = c.oid
   AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
  LEFT JOIN pg_class owner ON owner.oid = d.refobjid
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
 ORDER BY c.relname`

async function countTables(client: Client, names: readonly string[]): Promise<Record<string, number>> {
  const tables: Record<string, number> = {}
  if (!names.length) return tables
  // Uma ida ao servidor para todas (databaseCounts.ts): na nuvem, cada ida custa a latência inteira.
  const sql = names
    .map((name, index) => `SELECT ${index}::int AS i, count(*)::bigint AS n FROM public.${escapeIdentifier(name)}`)
    .join(' UNION ALL ')
  for (const row of (await client.query<{ i: number; n: string }>(sql)).rows) tables[names[row.i]] = Number(row.n)
  return tables
}

export const dumpArchive: ArchiveDumper = async ({ draft, binDir, archive, file, signal, run = runPgTool }) => {
  const client = new Client(postgresClientConfig(draft, POSTGRES_DATABASE))
  try {
    await client.connect()
  } catch (error) {
    throw typedPostgresError(error, 'connect')
  }
  client.on('error', () => undefined)
  let open = false
  let plan: DumpPlan
  let tables: Record<string, number>
  let schemaVersion: number
  let serverVersion: string | null
  try {
    // O pg_dump importa o snapshot ao começar; esta transação fica aberta e parada até ele terminar.
    await client.query('SET idle_in_transaction_session_timeout = 0; SET statement_timeout = 0')
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    open = true
    const snapshot = (await client.query<{ id: string }>('SELECT pg_export_snapshot() AS id')).rows[0].id
    plan = planDump(archive, (await client.query<PublicRelation>(RELATIONS_SQL)).rows)
    if (!plan.withData.includes('schema_migrations')) {
      throw new BackupError('SEM_BANCO', 'O banco de dados ainda não foi preparado por este app: não há o que guardar.')
    }
    tables = await countTables(client, plan.withData)
    schemaVersion = Number((await client.query<{ v: number | null }>('SELECT max(version) AS v FROM schema_migrations')).rows[0]?.v ?? 0)
    serverVersion = (await client.query<{ v: string }>("SELECT current_setting('server_version') AS v")).rows[0]?.v ?? null
    await runPgToolChecked(run, binDir, 'pg_dump', draft, archiveDumpArgs(file, snapshot, plan.exclude), signal)
  } finally {
    if (open) await client.query('ROLLBACK').catch(() => undefined)
    await client.end().catch(() => undefined)
  }
  const support = new Set(DUMP_SUPPORT_TABLES)
  const data = await hashDumpContent(binDir, file, support, signal)
  // As contagens das tabelas do arquivo e a versão do esquema entram junto: um
  // esquema novo (app atualizado) também pede arquivo novo.
  const own = Object.fromEntries(Object.entries(tables).filter(([name]) => !support.has(name)))
  const contentHash = createHash('sha256').update(`${data}\n${stableJson(own, 0)}\n${schemaVersion}`, 'utf8').digest('hex')
  return { serverVersion, schemaVersion, tables, contentHash, avisos: plan.avisos }
}
