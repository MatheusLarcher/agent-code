/**
 * O que a sincronização local ↔ nuvem copia, e em que ordem (pais antes dos
 * filhos, por causa das chaves estrangeiras).
 *
 * `ts` é a coluna que diz "quando esta linha mudou" — vence a mais nova.
 * `part` agrupa as linhas para comparar em blocos (contagem + maior `ts` por
 * grupo): só os grupos que divergem são lidos linha a linha. Sem `part`, a tabela
 * inteira é um grupo — só para tabelas pequenas.
 *
 * Fica FORA de propósito o que é desta máquina ou é fila de trabalho: device_kv,
 * leases, filas (agent_input_queue, conversation_outbox, memory_proposals), as
 * tarefas agendadas (rodariam nos dois PCs), telemetria (somar totais de dois
 * lados dobraria a conta) e o histórico de contexto.
 */
export interface SyncTable {
  table: string
  ts: string
  part?: string
}

export const SYNC_TABLES: readonly SyncTable[] = [
  { table: 'installations', ts: 'last_seen_at' },
  { table: 'projects', ts: 'updated_at' },
  { table: 'project_devices', ts: 'updated_at' },
  { table: 'global_kv', ts: 'updated_at' },
  { table: 'conversations', ts: 'updated_at' },
  { table: 'conversation_device_state', ts: 'updated_at', part: 'conversation_id' },
  { table: 'sdk_sessions', ts: 'mtime_ms', part: 'conversation_id' },
  { table: 'sdk_session_summaries', ts: 'mtime_ms', part: 'conversation_id' },
  { table: 'sdk_session_entries', ts: 'committed_at', part: 'conversation_id' },
  { table: 'memory_entries', ts: 'updated_at' },
  { table: 'board_items', ts: 'updated_at', part: 'conversation_id' },
  { table: 'board_item_events', ts: 'at', part: 'board_item_id' },
  { table: 'board_item_prints', ts: 'created_at', part: 'conversation_id' },
  { table: 'tasks', ts: 'updated_at', part: 'conversation_id' },
  { table: 'task_steps', ts: 'updated_at', part: 'task_id' },
  { table: 'task_deliverables', ts: 'updated_at', part: 'task_id' },
  { table: 'task_events', ts: 'at', part: 'task_id' },
  { table: 'task_board_links', ts: 'created_at' },
  { table: 'task_project_identity', ts: 'updated_at' }
]

export const TOMBSTONES = 'agent_code_sync_tombstones'

/**
 * Registro dos apagados, criado só nos bancos que sincronizam (fora das
 * migrations: o app sem sincronização não carrega nada disso). Sem ele, o que um
 * lado apaga de verdade (cartão do quadro, sessão reescrita) voltaria do outro.
 * Idempotente: roda a cada início da sincronização.
 */
export function syncSchemaSql(pks: ReadonlyMap<string, readonly string[]>): string {
  const triggers = SYNC_TABLES.filter(({ table }) => pks.has(table)).map(({ table, part }) => {
    const args = [part ?? '', ...(pks.get(table) ?? [])].map((value) => `'${value}'`).join(', ')
    return `CREATE OR REPLACE TRIGGER agent_code_sync_delete AFTER DELETE ON ${table}
  FOR EACH ROW EXECUTE FUNCTION agent_code_sync_tombstone(${args});`
  }).join('\n')
  return `
CREATE TABLE IF NOT EXISTS ${TOMBSTONES} (
  tbl text NOT NULL,
  pk jsonb NOT NULL,
  part text,
  deleted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tbl, pk)
);
CREATE OR REPLACE FUNCTION agent_code_sync_tombstone() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  j jsonb := to_jsonb(OLD);
  k jsonb := '[]'::jsonb;
  i int;
BEGIN
  FOR i IN 1..TG_NARGS - 1 LOOP
    k := k || jsonb_build_array(j ->> TG_ARGV[i]);
  END LOOP;
  INSERT INTO ${TOMBSTONES}(tbl, pk, part, deleted_at)
    VALUES (TG_TABLE_NAME, k, CASE WHEN TG_ARGV[0] = '' THEN '' ELSE coalesce(j ->> TG_ARGV[0], '') END, clock_timestamp())
    ON CONFLICT (tbl, pk) DO UPDATE SET deleted_at = EXCLUDED.deleted_at;
  RETURN OLD;
END $$;
${triggers}
DELETE FROM ${TOMBSTONES} WHERE deleted_at < clock_timestamp() - interval '60 days';
`
}
