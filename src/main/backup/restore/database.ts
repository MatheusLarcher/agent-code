import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Client, escapeIdentifier, escapeLiteral, type PoolClient } from 'pg'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import { POSTGRES_DATABASE } from '../../persistence/bootstrapStore'
import { pgToolEnv, runPgTool, type PgToolRunner } from '../../persistence/backup/pgTools'
import { pgExe } from '../../persistence/localPostgres'
import { applyPostgresMigrations } from '../../persistence/postgresMigrations'
import { postgresClientConfig } from '../../persistence/postgresProvisioning'
import { StorageError } from '../../persistence/types'
import { classifyTable } from '../inventory'
import { RestoreError } from './types'

/**
 * A volta do banco, em duas fases:
 *
 * 1. `prepareDatabase` (nada no banco em uso muda): cada dump vai para um banco
 *    AUXILIAR no mesmo servidor, passa pelas migrações desta versão do app, as
 *    linhas deste computador trocam de dono e as tabelas pedidas saem num SQL
 *    só de dados.
 * 2. `applyDatabase`: numa transação única no banco em uso — apaga as tabelas
 *    pedidas (e as que dependem delas), carrega os dados, confere a contagem de
 *    cada tabela e só então confirma. Qualquer erro desfaz a transação inteira.
 */

export interface DumpSource {
  archive: string
  file: string
  /** As tabelas pedidas que saem deste dump. */
  tables: string[]
}

export interface DatabaseRestoreInput {
  draft: PostgresConnectionDraft
  binDir: string
  dumps: DumpSource[]
  /** Esta instalação (as linhas de "este computador" do backup passam a ser dela). */
  installationId: string
  /** A instalação que fez o backup. */
  sourceInstallationId: string
  appVersion: string
  /** Pasta de trabalho desta restauração. */
  root: string
  id: string
  log(line: string): void
  run?: PgToolRunner
}

export interface PreparedDatabase {
  aux: string[]
  /** Cabeçalho e dados; o rodapé (conferência) entra na hora de aplicar. */
  bodyFile: string
  /** O SQL que a transação única roda. */
  sqlFile: string
  /** Linhas esperadas por tabela depois da cópia. */
  counts: Record<string, number>
  fks: ForeignKey[]
}

/** Tabelas com a "visão deste computador" (chave por instalação). */
const DEVICE_TABLES = ['project_devices', 'conversation_device_state'] as const

const NEWER_SCHEMA = 'Este backup foi feito por uma versão mais nova do Agent Code. Atualize o app e tente de novo.'

const ident = (name: string): string => `public.${escapeIdentifier(name)}`

async function connect(draft: PostgresConnectionDraft, database: string): Promise<Client> {
  const client = new Client(postgresClientConfig(draft, database))
  client.on('error', () => undefined)
  await client.connect()
  return client
}

async function withClient<T>(draft: PostgresConnectionDraft, database: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = await connect(draft, database)
  try {
    return await run(client)
  } finally {
    await client.end().catch(() => undefined)
  }
}

async function runTool(input: DatabaseRestoreInput, tool: 'pg_restore' | 'pg_dump' | 'psql', args: string[]): Promise<void> {
  const { env, dispose } = await pgToolEnv(input.draft)
  try {
    const result = await (input.run ?? runPgTool)(pgExe(input.binDir, tool), args, env)
    if (result.code !== 0) {
      const lines = result.stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      const errors = lines.filter((line) => /error|erro|fatal|exception/i.test(line))
      input.log(`restauração: ${tool} saiu com ${result.code}: ${(errors.length ? errors : lines).slice(-3).join(' | ')}`)
      throw new RestoreError(`O banco do backup não pôde ser ${tool === 'psql' ? 'gravado' : 'lido'}.`)
    }
  } finally {
    await dispose()
  }
}

const tablesIn = async (client: Client): Promise<Set<string>> =>
  new Set(
    (
      await client.query<{ name: string }>(
        `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`
      )
    ).rows.map((row) => row.name)
  )

/** Copia a linha desta instalação do banco em uso para o auxiliar (as migrações e as chaves estrangeiras precisam dela). */
async function copyInstallationRow(target: Client, aux: Client, installationId: string): Promise<void> {
  const row = (await target.query<{ data: unknown }>('SELECT row_to_json(i) AS data FROM installations i WHERE installation_id = $1', [installationId])).rows[0]
  if (!row) return
  await aux.query(
    'INSERT INTO installations SELECT * FROM json_populate_record(NULL::installations, $1::json) ON CONFLICT DO NOTHING',
    [JSON.stringify(row.data)]
  )
}

async function prepareOne(input: DatabaseRestoreInput, target: Client, dump: DumpSource, aux: string, targetTables: Set<string>, counts: Record<string, number>): Promise<string | null> {
  await runTool(input, 'pg_restore', [
    '--no-password',
    `--dbname=${aux}`,
    '--exit-on-error',
    '--single-transaction',
    '--no-owner',
    '--no-privileges',
    '--no-publications',
    '--no-subscriptions',
    '--no-security-labels',
    dump.file
  ])
  const tables = await withClient(input.draft, aux, async (client) => {
    await copyInstallationRow(target, client, input.installationId)
    try {
      await applyPostgresMigrations(client as unknown as PoolClient, input.installationId, input.appVersion)
    } catch (error) {
      if (error instanceof StorageError && error.code === 'SCHEMA_TOO_NEW') throw new RestoreError(NEWER_SCHEMA, { cause: error })
      throw error
    }
    const present = await tablesIn(client)
    const tables = dump.tables.filter((name) => present.has(name) && targetTables.has(name))
    if (input.sourceInstallationId !== input.installationId) {
      for (const table of DEVICE_TABLES.filter((name) => tables.includes(name))) {
        await client.query(`DELETE FROM ${ident(table)} WHERE installation_id = $1`, [input.installationId])
        await client.query(`UPDATE ${ident(table)} SET installation_id = $1 WHERE installation_id = $2`, [input.installationId, input.sourceInstallationId])
      }
    }
    for (const table of tables) {
      counts[table] = Number((await client.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${ident(table)}`)).rows[0].n)
    }
    return tables
  })
  if (!tables.length) return null
  const file = join(input.root, `dados-${dump.archive}.sql`)
  await runTool(input, 'pg_dump', [
    '--no-password',
    '--data-only',
    '--format=plain',
    ...tables.map((name) => `--table=${ident(name)}`),
    `--file=${file}`,
    aux
  ])
  return file
}

export interface ForeignKey {
  table: string
  name: string
  deferrable: boolean
}

/** As tabelas que apontam para as pedidas (direta ou indiretamente): entram no TRUNCATE. */
async function dependents(target: Client, tables: readonly string[]): Promise<string[]> {
  const result = await target.query<{ child: string; parent: string }>(
    `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k
       JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE k.contype = 'f' AND n.nspname = 'public'`
  )
  const all = new Set(tables)
  for (let grew = true; grew; ) {
    grew = false
    for (const { child, parent } of result.rows) {
      if (all.has(parent) && !all.has(child)) {
        all.add(child)
        grew = true
      }
    }
  }
  return [...all].filter((name) => !tables.includes(name)).sort()
}

async function foreignKeys(target: Client, tables: readonly string[]): Promise<ForeignKey[]> {
  return (
    await target.query<ForeignKey>(
      `SELECT c.relname AS table, k.conname AS name, k.condeferrable AS deferrable FROM pg_constraint k
         JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE k.contype = 'f' AND n.nspname = 'public' AND c.relname = ANY($1::text[])`,
      [tables]
    )
  ).rows
}

function dollar(text: string): string {
  let tag = 'json'
  while (text.includes(`$${tag}$`)) tag += 'x'
  return `$${tag}$${text}$${tag}$`
}

function headerSql(installations: unknown[], truncate: readonly string[], fks: readonly ForeignKey[]): string {
  const lines = [
    "SELECT pg_catalog.set_config('statement_timeout', '0', true);",
    // As instalações do backup (as linhas apontam para elas); as que já existem ficam.
    `INSERT INTO public.installations SELECT * FROM json_populate_recordset(NULL::public.installations, ${dollar(JSON.stringify(installations))}::json) ON CONFLICT DO NOTHING;`,
    // Chaves estrangeiras conferidas no fim da transação: a ordem das linhas no dump não importa.
    ...fks.filter((fk) => !fk.deferrable).map((fk) => `ALTER TABLE ${ident(fk.table)} ALTER CONSTRAINT ${escapeIdentifier(fk.name)} DEFERRABLE;`),
    'SET CONSTRAINTS ALL DEFERRED;',
    `TRUNCATE TABLE ${truncate.map(ident).join(', ')};`
  ]
  return `${lines.join('\n')}\n`
}

function footerSql(counts: Record<string, number>, fks: readonly ForeignKey[], forceFailure: boolean): string {
  const checks = Object.entries(counts).map(
    ([table, n]) =>
      `  SELECT count(*) INTO n FROM ${ident(table)}; IF n <> ${n} THEN RAISE EXCEPTION 'tabela %: % linhas, esperado ${n}', ${escapeLiteral(table)}, n; END IF;`
  )
  const names = Object.keys(counts).map(escapeLiteral).join(', ')
  return [
    "SELECT pg_catalog.set_config('search_path', 'public', true);",
    'SET CONSTRAINTS ALL IMMEDIATE;',
    ...fks.filter((fk) => !fk.deferrable).map((fk) => `ALTER TABLE ${ident(fk.table)} ALTER CONSTRAINT ${escapeIdentifier(fk.name)} NOT DEFERRABLE;`),
    'DO $check$ DECLARE n bigint; BEGIN',
    ...checks,
    'END $check$;',
    ...(forceFailure ? ["DO $f$ BEGIN RAISE EXCEPTION 'falha forçada (teste)'; END $f$;"] : []),
    // Os contadores (serial/identity) depois do maior id restaurado.
    `DO $seq$ DECLARE r record; v bigint; BEGIN
  FOR r IN SELECT c.relname AS tbl, a.attname AS col, pg_get_serial_sequence(format('public.%I', c.relname), a.attname) AS seq
             FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
            WHERE ns.nspname = 'public' AND c.relname = ANY(ARRAY[${names || "''"}]::text[]) LOOP
    IF r.seq IS NOT NULL THEN
      EXECUTE format('SELECT max(%I)::bigint FROM public.%I', r.col, r.tbl) INTO v;
      PERFORM setval(r.seq, COALESCE(v, 1), v IS NOT NULL);
    END IF;
  END LOOP;
END $seq$;`,
    ''
  ].join('\n')
}

export async function dropAuxDatabases(draft: PostgresConnectionDraft, names: readonly string[], log: (line: string) => void): Promise<void> {
  if (!names.length) return
  await withClient(draft, draft.maintenanceDatabase || 'postgres', async (admin) => {
    for (const name of names) {
      await admin.query(`DROP DATABASE IF EXISTS ${escapeIdentifier(name)} WITH (FORCE)`).catch((error: unknown) => {
        log(`restauração: banco auxiliar ${name} não foi apagado: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
  }).catch((error: unknown) => log(`restauração: sem conexão para apagar os bancos auxiliares: ${error instanceof Error ? error.message : String(error)}`))
}

export const auxDatabaseName = (id: string, archive: string): string => `agentcode_restauracao_${id}_${archive}`.replace(/[^a-z0-9_]/g, '_')

/** Fase 1: monta os bancos auxiliares e o SQL da cópia. Em falha, apaga o que criou. */
export async function prepareDatabase(input: DatabaseRestoreInput, onAux: (name: string) => Promise<void>): Promise<PreparedDatabase> {
  await mkdir(input.root, { recursive: true })
  const aux: string[] = []
  const counts: Record<string, number> = {}
  const dataFiles: string[] = []
  try {
    const target = await connect(input.draft, POSTGRES_DATABASE)
    try {
      const targetTables = await tablesIn(target)
      await withClient(input.draft, input.draft.maintenanceDatabase || 'postgres', async (admin) => {
        for (const dump of input.dumps) {
          const name = auxDatabaseName(input.id, dump.archive)
          aux.push(name)
          await onAux(name)
          await admin.query(`DROP DATABASE IF EXISTS ${escapeIdentifier(name)} WITH (FORCE)`)
          await admin.query(`CREATE DATABASE ${escapeIdentifier(name)} TEMPLATE template0`)
        }
      })
      for (const [index, dump] of input.dumps.entries()) {
        const file = await prepareOne(input, target, dump, aux[index], targetTables, counts)
        if (file) dataFiles.push(file)
      }
      const tables = Object.keys(counts)
      const installations: unknown[] = []
      for (const name of aux) {
        await withClient(input.draft, name, async (client) => {
          installations.push(...(await client.query<{ data: unknown }>('SELECT row_to_json(i) AS data FROM installations i')).rows.map((row) => row.data))
        })
      }
      const extra = await dependents(target, tables)
      // Uma tabela de OUTRO grupo apontando para estas seria apagada junto: recusa em vez de levar dado que não foi pedido.
      const foreign = extra.filter((name) => classifyTable(name)?.kind === 'dado')
      if (foreign.length) {
        input.log(`restauração: tabelas de outro grupo dependem das pedidas: ${foreign.join(', ')}`)
        throw new RestoreError('Este grupo não pode ser restaurado sozinho nesta versão do app. Marque também os outros grupos.')
      }
      const truncate = [...tables, ...extra]
      const fks = await foreignKeys(target, tables)
      const bodyFile = join(input.root, 'copia-corpo.sql')
      await writeBody(bodyFile, headerSql(installations, truncate, fks), dataFiles)
      return { aux, bodyFile, sqlFile: join(input.root, 'copia.sql'), counts, fks }
    } finally {
      await target.end().catch(() => undefined)
    }
  } catch (error) {
    await dropAuxDatabases(input.draft, aux, input.log)
    if (error instanceof RestoreError) throw error
    input.log(`restauração: banco auxiliar falhou: ${error instanceof Error ? error.message : String(error)}`)
    throw new RestoreError('O banco do backup não pôde ser preparado.', { cause: error })
  }
}

const EMPTY_SEARCH_PATH = "SELECT pg_catalog.set_config('search_path', '', false);"

/**
 * O pg_dump zera o `search_path` no começo do arquivo; os gatilhos do app
 * (change_log) usam nomes sem esquema e falhariam. Troca só essa linha do
 * cabeçalho por `public`; os dados passam intactos.
 */
function keepPublicSearchPath(): Transform {
  let head = ''
  let passing = false
  const release = (push: (text: string) => void): void => {
    passing = true
    push(head.replace(EMPTY_SEARCH_PATH, "SELECT pg_catalog.set_config('search_path', 'public', false);"))
    head = ''
  }
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (passing) return callback(null, chunk)
      head += chunk.toString('utf8')
      if (head.includes(EMPTY_SEARCH_PATH) || head.length > 1_048_576) release((text) => this.push(text))
      callback()
    },
    flush(callback) {
      if (!passing) release((text) => this.push(text))
      callback()
    }
  })
}

async function writeBody(file: string, header: string, dataFiles: readonly string[]): Promise<void> {
  const out = createWriteStream(file)
  out.write(header)
  for (const data of dataFiles) await pipeline(createReadStream(data), keepPublicSearchPath(), out, { end: false })
  await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())))
}

/** Fase 2: a transação única no banco em uso. `forceFailure` só nos testes (prova que nada fica pela metade). */
export async function applyDatabase(input: DatabaseRestoreInput, prepared: PreparedDatabase, forceFailure = false): Promise<void> {
  const out = createWriteStream(prepared.sqlFile)
  await pipeline(createReadStream(prepared.bodyFile), out, { end: false })
  const footer = footerSql(prepared.counts, prepared.fks, forceFailure)
  await new Promise<void>((resolve, reject) => out.end(footer, (error?: Error | null) => (error ? reject(error) : resolve())))
  await runTool(input, 'psql', [
    '--no-psqlrc',
    '--quiet',
    '--set=ON_ERROR_STOP=1',
    '--single-transaction',
    `--dbname=${POSTGRES_DATABASE}`,
    `--file=${prepared.sqlFile}`
  ])
}
