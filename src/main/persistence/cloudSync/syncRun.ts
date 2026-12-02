import type { Pool } from 'pg'
import { divergentGroups, planSync, type GroupSummary, type SideState } from './syncPlan'
import { SYNC_TABLES, TOMBSTONES, syncSchemaSql, type SyncTable } from './syncTables'

/** Linhas por lote na cópia (a sessão do agente tem linhas grandes). */
const BATCH = 100

export interface SyncCounts {
  enviados: number
  recebidos: number
  apagados: number
  falhas: number
  primeiraFalha?: string
}

interface TableMeta {
  columns: string[]
  pk: string[]
  tsIsTime: boolean
}

async function tableMeta(pool: Pool, table: string, ts: string): Promise<TableMeta | null> {
  const cols = await pool.query<{ column_name: string; serial: boolean; data_type: string }>(
    `SELECT column_name, coalesce(column_default, '') LIKE 'nextval(%' AS serial, data_type
     FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  )
  if (!cols.rowCount) return null
  const pk = await pool.query<{ attname: string }>(
    `SELECT a.attname FROM pg_index i
     JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
     WHERE i.indrelid = $1::regclass AND i.indisprimary
     ORDER BY array_position(i.indkey::int2[], a.attnum)`,
    [`public.${table}`]
  )
  const tsCol = cols.rows.find((row) => row.column_name === ts)
  if (!pk.rowCount || !tsCol) return null
  return {
    // Coluna de sequência (ordinal) fica com o valor do destino: copiar o número
    // de outro banco colidiria com a sequência de lá.
    columns: cols.rows.filter((row) => !row.serial).map((row) => row.column_name),
    pk: pk.rows.map((row) => row.attname),
    tsIsTime: tsCol.data_type.startsWith('timestamp')
  }
}

const q = (name: string): string => `"${name.replace(/"/g, '""')}"`

/** A coluna de "quando mudou" em microssegundos (bigint), dos dois tipos usados. */
function tsMicros(spec: SyncTable, meta: TableMeta): string {
  return meta.tsIsTime ? `(extract(epoch from t.${q(spec.ts)}) * 1000000)::bigint` : `(t.${q(spec.ts)} * 1000)::bigint`
}

function partExpr(spec: SyncTable): string {
  return spec.part ? `coalesce(t.${q(spec.part)}::text, '')` : `''`
}

function keyExpr(meta: TableMeta): string {
  return `jsonb_build_array(${meta.pk.map((col) => `t.${q(col)}::text`).join(', ')})`
}

async function summaries(pool: Pool, spec: SyncTable, meta: TableMeta): Promise<Map<string, GroupSummary>> {
  const result = await pool.query<{ g: string; n: number; m: string }>(
    `SELECT ${partExpr(spec)} AS g, count(*)::int AS n, max(${tsMicros(spec, meta)})::text AS m
     FROM ${q(spec.table)} t GROUP BY 1`
  )
  return new Map(result.rows.map((row) => [row.g, { rows: row.n, maxTs: row.m }]))
}

async function sideState(pool: Pool, spec: SyncTable, meta: TableMeta, group: string): Promise<SideState> {
  const rows = await pool.query<{ k: unknown; ts: string }>(
    `SELECT ${keyExpr(meta)} AS k, ${tsMicros(spec, meta)}::text AS ts FROM ${q(spec.table)} t WHERE ${partExpr(spec)} = $1`,
    [group]
  )
  const tombs = await pool.query<{ k: unknown; ts: string }>(
    `SELECT pk AS k, (extract(epoch from deleted_at) * 1000000)::bigint::text AS ts
     FROM ${TOMBSTONES} WHERE tbl = $1 AND part = $2`,
    [spec.table, group]
  )
  const toMap = (list: Array<{ k: unknown; ts: string }>): Map<string, bigint> =>
    new Map(list.map((row) => [JSON.stringify(row.k), BigInt(row.ts)]))
  return { rows: toMap(rows.rows), tombs: toMap(tombs.rows) }
}

/** Copia as linhas `keys` de `from` para `to`. Vale a mais nova: no destino, só
 *  sobrescreve linha mais antiga. A `revision` (CAS do app) nunca anda para trás. */
async function copyRows(
  from: Pool,
  to: Pool,
  spec: SyncTable,
  meta: TableMeta,
  columns: string[],
  group: string,
  keys: string[],
  counts: SyncCounts
): Promise<number> {
  const cols = columns.map(q).join(', ')
  const updatable = columns.filter((col) => !meta.pk.includes(col))
  const sets = updatable.map((col) =>
    col === 'revision' ? `revision = GREATEST(t.revision, EXCLUDED.revision) + 1` : `${q(col)} = EXCLUDED.${q(col)}`
  )
  const onConflict = sets.length
    ? `ON CONFLICT (${meta.pk.map(q).join(', ')}) DO UPDATE SET ${sets.join(', ')} WHERE t.${q(spec.ts)} < EXCLUDED.${q(spec.ts)}`
    : 'ON CONFLICT DO NOTHING'
  const insert = `INSERT INTO ${q(spec.table)} AS t (${cols})
    SELECT ${cols} FROM jsonb_populate_recordset(NULL::${q(spec.table)}, $1::jsonb) ${onConflict}`
  let copied = 0
  for (let i = 0; i < keys.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH)
    const read = await from.query<{ r: unknown }>(
      `SELECT to_jsonb(t) AS r FROM ${q(spec.table)} t
       WHERE ${partExpr(spec)} = $2 AND ${keyExpr(meta)} = ANY($1::jsonb[])
       ORDER BY ${tsMicros(spec, meta)}`,
      [slice, group]
    )
    const rows = read.rows.map((row) => row.r)
    try {
      await to.query(insert, [JSON.stringify(rows)])
      copied += rows.length
    } catch {
      // Um lote recusado (chave estrangeira, outra unicidade): linha a linha, para
      // uma linha ruim não segurar as outras. A que falha tenta de novo na próxima rodada.
      // ponytail: linha que sempre falha (ex.: mesmo rel_path com ids diferentes) é tentada toda rodada.
      for (const row of rows) {
        try {
          await to.query(insert, [JSON.stringify([row])])
          copied += 1
        } catch (error) {
          counts.falhas += 1
          counts.primeiraFalha ??= `${spec.table}: ${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
  }
  return copied
}

async function deleteRows(pool: Pool, spec: SyncTable, meta: TableMeta, items: Array<[string, bigint]>): Promise<number> {
  let deleted = 0
  for (const [key, tomb] of items) {
    const result = await pool.query(
      `DELETE FROM ${q(spec.table)} t WHERE ${keyExpr(meta)} = $1::jsonb AND ${tsMicros(spec, meta)} <= $2::bigint`,
      [key, tomb.toString()]
    )
    deleted += result.rowCount ?? 0
    // O gatilho anotou a remoção com o relógio deste lado; vale o instante da original.
    await pool.query(`UPDATE ${TOMBSTONES} SET deleted_at = to_timestamp($3::bigint / 1000000.0) WHERE tbl = $1 AND pk = $2::jsonb`, [
      spec.table,
      key,
      tomb.toString()
    ])
  }
  return deleted
}

const metaCache = new WeakMap<Pool, Map<string, TableMeta | null>>()

async function cachedMeta(pool: Pool, spec: SyncTable): Promise<TableMeta | null> {
  let byTable = metaCache.get(pool)
  if (!byTable) metaCache.set(pool, (byTable = new Map()))
  if (!byTable.has(spec.table)) byTable.set(spec.table, await tableMeta(pool, spec.table, spec.ts))
  return byTable.get(spec.table) ?? null
}

/** Cria o registro dos apagados nos dois lados (idempotente). */
export async function ensureSyncSchema(local: Pool, cloud: Pool): Promise<void> {
  for (const pool of [local, cloud]) {
    const pks = new Map<string, string[]>()
    for (const spec of SYNC_TABLES) {
      const meta = await cachedMeta(pool, spec)
      if (meta) pks.set(spec.table, meta.pk)
    }
    // Tabela que este lado ainda não tem (schema mais antigo) não ganha gatilho.
    await pool.query(syncSchemaSql(pks))
  }
}

/**
 * Mesma memória (mesmo `rel_path`) criada nos dois lados com ids diferentes: a unicidade do caminho
 * impede a cópia e cada lado ficaria com a sua para sempre. Vale a mais nova; a mais antiga é
 * aposentada no lado dela e ganha um caminho próprio (`retiradas-sync/<id>.md`), e a cópia normal
 * leva as duas para os dois lados. Devolve quantas foram aposentadas.
 */
export async function resolverCaminhosRepetidos(local: Pool, cloud: Pool): Promise<number> {
  const ler = async (pool: Pool): Promise<Map<string, { id: string; ts: bigint }>> => {
    const r = await pool.query<{ id: string; rel_path: string; ts: string }>(
      `SELECT id, rel_path, (extract(epoch from updated_at) * 1000000)::bigint::text AS ts FROM memory_entries`
    )
    return new Map(r.rows.map((x) => [x.rel_path, { id: x.id, ts: BigInt(x.ts) }]))
  }
  const [l, c] = await Promise.all([ler(local), ler(cloud)])
  let aposentadas = 0
  for (const [caminho, a] of l) {
    const b = c.get(caminho)
    if (!b || b.id === a.id) continue
    const [pool, velha] = a.ts < b.ts ? [local, a] : [cloud, b]
    await pool.query(
      `UPDATE memory_entries SET status = 'retired', rel_path = $2, revision = revision + 1, updated_at = clock_timestamp() WHERE id = $1`,
      [velha.id, `retiradas-sync/${velha.id}.md`]
    )
    aposentadas += 1
  }
  return aposentadas
}

/** Uma rodada completa: compara cada tabela e aplica o plano nos dois sentidos. */
export async function syncOnce(local: Pool, cloud: Pool): Promise<SyncCounts> {
  const counts: SyncCounts = { enviados: 0, recebidos: 0, apagados: 0, falhas: 0 }
  const [ml, mc] = await Promise.all([cachedMeta(local, SYNC_TABLES.find((t) => t.table === 'memory_entries')!), cachedMeta(cloud, SYNC_TABLES.find((t) => t.table === 'memory_entries')!)])
  if (ml && mc) counts.apagados += await resolverCaminhosRepetidos(local, cloud)
  for (const spec of SYNC_TABLES) {
    const [lm, cm] = await Promise.all([cachedMeta(local, spec), cachedMeta(cloud, spec)])
    if (!lm || !cm) continue
    const columns = lm.columns.filter((col) => cm.columns.includes(col))
    const [ls, cs] = await Promise.all([summaries(local, spec, lm), summaries(cloud, spec, cm)])
    // Remoções sem linha nenhuma do lado (grupo todo apagado) aparecem como grupo divergente pela contagem.
    for (const group of divergentGroups(ls, cs)) {
      const [l, c] = await Promise.all([sideState(local, spec, lm, group), sideState(cloud, spec, cm, group)])
      const plan = planSync(l, c)
      counts.enviados += await copyRows(local, cloud, spec, lm, columns, group, plan.push, counts)
      counts.recebidos += await copyRows(cloud, local, spec, cm, columns, group, plan.pull, counts)
      counts.apagados += (await deleteRows(cloud, spec, cm, plan.deleteCloud)) + (await deleteRows(local, spec, lm, plan.deleteLocal))
    }
  }
  return counts
}

