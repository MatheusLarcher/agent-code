import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Client } from 'pg'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import { POSTGRES_DATABASE } from '../../persistence/bootstrapStore'
import { postgresClientConfig } from '../../persistence/postgresProvisioning'
import { BACKUP_GROUPS, tablesOfGroup } from '../inventory'

/**
 * Impressão digital barata dos dados, para saber se "pararam de mudar":
 * - banco: soma de inserções + alterações + remoções (`pg_stat_user_tables`)
 *   das tabelas dos três grupos;
 * - pastas: quantidade de arquivos, soma dos tamanhos e o maior mtime — só
 *   `lstat`, sem ler conteúdo e sem seguir link.
 * Banco fora do ar = só as pastas. Nunca lança.
 */

/** Teto da caminhada: pasta gigante não pode travar a conferência. */
const MAX_ENTRIES = 200_000

export type CountChanges = (draft: PostgresConnectionDraft, tables: string[]) => Promise<number>

export interface FingerprintDeps {
  database(): Promise<{ draft: PostgresConnectionDraft } | null>
  dataPaths(): string[]
  log(line: string): void
  /** O padrão consulta o PostgreSQL; os testes injetam outro. */
  countChanges?: CountChanges
}

export const pgCountChanges: CountChanges = async (draft, tables) => {
  const client = new Client(postgresClientConfig(draft, POSTGRES_DATABASE))
  client.on('error', () => undefined)
  try {
    await client.connect()
    const result = await client.query<{ n: string }>(
      'SELECT COALESCE(SUM(n_tup_ins + n_tup_upd + n_tup_del), 0)::text AS n FROM pg_stat_user_tables WHERE relname = ANY($1)',
      [tables]
    )
    return Number(result.rows[0]?.n ?? 0)
  } finally {
    await client.end().catch(() => undefined)
  }
}

interface Walk {
  count: number
  bytes: number
  maxMtime: number
  entries: number
}

async function walk(path: string, acc: Walk): Promise<void> {
  if (acc.entries >= MAX_ENTRIES) return
  acc.entries += 1
  let info
  try {
    info = await lstat(path)
  } catch {
    return
  }
  if (info.isSymbolicLink()) return
  acc.maxMtime = Math.max(acc.maxMtime, Math.floor(info.mtimeMs))
  if (info.isFile()) {
    acc.count += 1
    acc.bytes += info.size
    return
  }
  if (!info.isDirectory()) return
  let names: string[]
  try {
    names = await readdir(path)
  } catch {
    return
  }
  for (const name of names) await walk(join(path, name), acc)
}

export async function computeFingerprint(deps: FingerprintDeps): Promise<string> {
  let db = 'sem-banco'
  try {
    const database = await deps.database()
    if (database) {
      const tables = BACKUP_GROUPS.flatMap(tablesOfGroup)
      db = String(await (deps.countChanges ?? pgCountChanges)(database.draft, tables))
    }
  } catch (error) {
    deps.log(`backup: impressão digital sem o banco (${error instanceof Error ? error.message : String(error)})`)
  }
  const acc: Walk = { count: 0, bytes: 0, maxMtime: 0, entries: 0 }
  for (const path of deps.dataPaths()) await walk(path, acc)
  return `db:${db}|arquivos:${acc.count}:${acc.bytes}:${acc.maxMtime}`
}
