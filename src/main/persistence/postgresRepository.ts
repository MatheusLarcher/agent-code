import { novoPedidoIds, statusDoChecklist, unirUso, type BoardPedidoInput } from '../board/boardPedido'
import type { BoardUso } from '../../shared/ipc'
import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'
import type { SessionStore } from '@anthropic-ai/claude-agent-sdk'
import type { ClientConfig, Pool, PoolClient } from 'pg'
import { parseStoredAppConfig } from './configData'
import { lockPostgresTransferRecords, postgresTransferClock, prepareTransferRecords, readPostgresTransferRecords, type TransferRecords } from './transferRecords'
import { mapBreathing } from '../perf/breather'
import { CONVERSATION_DIGEST_SQL } from './postgresConversationDigest'
import { ConversationOriginReader, type ConversationOrigins } from './postgresConversationOrigin'
import { hashAggregate, hashJson, hashText, normalizeJson, type JsonValue } from './hashes'
import { PostgresChangeFeed } from './postgresChangeFeed'
import { ChangeLogPruner, pruneInBatches } from './changeLogPruner'
import { TokenUsagePruner } from './tokenUsagePruner'
import { ContextBlobPruner } from './contextBlobPruner'
import {
  deletePostgresContextTurns,
  listPostgresContextTurns,
  prunePostgresOrphanContextBlobs,
  readPostgresContextTurn,
  savePostgresContextTurn
} from './postgresContextHistory'
import {
  addPostgresHandoffTime,
  createPostgresHandoffEnvios,
  listPostgresHandoffEnvios,
  updatePostgresHandoffEntrega,
  updatePostgresHandoffEnvio
} from './postgresHandoff'
import { normalizeHandoffTimeAdd } from '../handoffTracking/handoffModel'
import type { HandoffEnvio } from '../../shared/handoffTracking'
import { CENTRAL_ID } from '../../shared/central'
import type { ContextTurnDetail, ContextTurnSummary } from '../../shared/contextSnapshot'
import { createPostgresSessionStore } from './postgresSessionStore'
import { hotPathTransaction } from './postgresSessionSetup'
import { rollbackOrDiscard } from './postgresTimeouts'
import { writePostgresTelemetryBatch } from './postgresTelemetryBatch'
import type { TelemetryBatch } from './telemetryBatch'
import {
  ensurePostgresBoardParent,
  ensurePostgresBoardPedido,
  ensurePostgresBoardReplyKind,
  ensurePostgresBoardUserAction
} from './postgresBoardParent'
import { BoardPrintPruner } from './boardPrintPruner'
import type { BoardItemPrintQuery, BoardItemPrintRecord, BoardItemPrintWrite } from './boardPrintTypes'
import {
  addPostgresBoardItemPrint,
  ensurePostgresBoardPrints,
  getPostgresBoardItemPrint,
  listPostgresBoardItemPrints,
  prunePostgresBoardItemPrints
} from './postgresBoardPrints'
import * as pgTarefas from './postgresTarefas'
import type { TarefaClaim, TarefaEstadoPatch, TarefaFimRodada, TarefaRegistro } from './tarefaTypes'
import type { Tarefa, TarefaRodada } from '../../shared/tarefas'
import { mergeDeviceState, splitDeviceFields } from './conversationScope'
import {
  decodePostgresJson,
  decodePostgresText,
  encodePostgresJsonParam,
  encodePostgresText
} from './postgresEncoding'
import {
  assertPoCreate,
  assertPoWrite,
  BOARD_EVENT_COLUMNS,
  boardItemEventFromRow,
  boardItemFromRow,
  boardItemId,
  boardSelectColumns,
  compareBoardItems,
  newBoardItemEvent,
  normalizeSourceItems,
  planBoardSourceSync,
  planPoWriteEvent,
  type BoardItemEventRow,
  type BoardItemRow
} from '../board/boardModel'
import {
  boardReplyKindValue,
  boardUserActionText,
  nextBoardReplyKind,
  nextBoardUserAction
} from '../board/boardUserAction'
import {
  assertDeliverableKind,
  assertStepFinalStatus,
  assertStepKind,
  assertTaskFence,
  assertTaskTransition,
  normalizeTaskCreate,
  TASK_LEASE_TTL_MS,
  taskDeliverableFromRow,
  taskEventFromRow,
  taskFromRow,
  taskStepFromRow,
  LEASE_RELEASING_STATUSES,
  type TaskDeliverableRow,
  type TaskEventRow,
  type TaskRow,
  type TaskStepRow
} from '../tasks/taskModel'
import {
  assertProposalLease,
  assertMemoryProposalApplication,
  MEMORY_ENTRY_COLUMNS,
  MEMORY_PROPOSAL_COLUMNS,
  MEMORY_PROPOSAL_LEASE_TTL_MS,
  memoryEntryFromRow,
  memoryProposalFromRow,
  newMemoryId,
  normalizeMemoryEntryWrite,
  type MemoryEntryRow,
  type MemoryProposalRow
} from '../memory/memoryModel'
import {
  StorageError,
  type MemoryEntry,
  type MemoryEntryStatus,
  type MemoryEntryWrite,
  type MemoryProposal,
  type MemoryProposalClaim,
  type MemoryProposalCreate,
  type MemoryProposalQuery,
  type MemoryProposalSettle,
  type ApplicationSnapshot,
  type BoardItem,
  type BoardItemEvent,
  type BoardItemStatus,
  type BoardDismissBy,
  type BoardPoCreate,
  type BoardPoWrite,
  type BoardQuery,
  type BoardSyncInput,
  type ConversationDelete,
  type ConversationLease,
  type ConversationRecord,
  type ConversationWrite,
  type ConversationWriteResult,
  type PreparedConversationWrite,
  type ContextTurnWrite,
  type ExportSnapshot,
  type HandoffEntregaPatch,
  type HandoffEnvioCreate,
  type HandoffEnvioPatch,
  type HandoffEnvioQuery,
  type HandoffTimeAdd,
  type KvAddress,
  type KvScope,
  type KvWrite,
  type LeaseFence,
  type LlmCall,
  type LlmCallInsert,
  type LlmCallUsageUpdate,
  type LlmUsageTotal,
  type PersistenceRepository,
  type AgentInputQueueItem,
  type ConversationOutboxItem,
  type RepositoryChange,
  type RepositoryChangeHandler,
  type VersionedConversation,
  type ConversationQuery,
  type ProjectConversationCount,
  type Task,
  type TaskClaim,
  type TaskClaimFilter,
  type TaskCreate,
  type TaskDeliverable,
  type TaskDeliverableAdd,
  type TaskEvent,
  type TaskEventAppend,
  type TaskQuery,
  type TaskStep,
  type TaskStepAppend,
  type TaskStepFinish,
  type TaskTransition,
  type TaskBoardLinkWrite,
  type TurnTimeInsert,
  type VersionedKv
} from './types'
import type { TurnTimeTotals } from '../../shared/ipc'

const TASK_COLUMNS = `id, conversation_id, project_cwd, title, goal, acceptance_json, status, owner_agent,
  write_scope_json, parent_task_id, attempts, max_attempts, lease_token, lease_expires_at, fencing_epoch,
  revision, created_at, updated_at`
const STEP_COLUMNS = `id, task_id, seq, kind, status, agent, sdk_session_id, started_at, finished_at, error_json,
  revision, created_at, updated_at`
const DELIVERABLE_COLUMNS = `id, task_id, step_id, kind, summary, payload_path, payload_hash, verified, verified_by,
  revision, created_at, updated_at`
const EVENT_COLUMNS = 'id, task_id, step_id, at, kind, data_json'
const LLM_CALL_COLUMNS = `id, conv_id, turn_id, node_id, parent_node_id, subagent_type, task_description, seq,
  model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, input_preview,
  output_preview, created_at`

type LockedTaskRow = TaskRow & { lease_live: boolean | null }

/** Texto opcional do PO: string vazia vira `null` (limpar o campo), e o resto
 *  passa pelo mesmo escape de texto das outras colunas. */
function nullableText(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed ? encodePostgresText(trimmed) : null
}

/** O inverso de `nullableText` para o que já está gravado. */
function decodeNullable(value: string | null): string | null {
  return value === null ? null : decodePostgresText(value)
}

/** O driver devolve `timestamptz` como `Date`; o modelo do quadro trabalha com
 *  ISO em texto, igual ao SQLite. Converter aqui mantém os dois backends
 *  devolvendo exatamente a mesma forma. */
function decodeBoardRow(row: BoardItemRow): BoardItemRow {
  const stamp = (value: unknown): string | null =>
    value === null || value === undefined ? null : iso(value as Date | string)
  return {
    ...row,
    source_title: decodePostgresText(row.source_title ?? ''),
    active_form: row.active_form === null ? null : decodePostgresText(row.active_form),
    po_title: row.po_title === null ? null : decodePostgresText(row.po_title),
    po_note: row.po_note === null ? null : decodePostgresText(row.po_note),
    po_reason: row.po_reason === null ? null : decodePostgresText(row.po_reason),
    // Aditiva: ausente (coluna não lida) continua ausente.
    ...(row.po_user_action ? { po_user_action: decodePostgresText(row.po_user_action) } : {}),
    po_at: stamp(row.po_at),
    dismissed_at: stamp(row.dismissed_at),
    created_at: stamp(row.created_at) ?? new Date(0).toISOString(),
    updated_at: stamp(row.updated_at) ?? new Date(0).toISOString()
  }
}

function decodeTaskRow(row: TaskRow): TaskRow {
  return {
    ...row,
    title: decodePostgresText(row.title),
    goal: decodePostgresText(row.goal),
    acceptance_json: decodePostgresJson(normalizeJson(row.acceptance_json)),
    write_scope_json: decodePostgresJson(normalizeJson(row.write_scope_json))
  }
}

function decodeStepRow(row: TaskStepRow): TaskStepRow {
  return {
    ...row,
    error_json: row.error_json === null ? null : decodePostgresJson(normalizeJson(row.error_json))
  }
}

function decodeDeliverableRow(row: TaskDeliverableRow): TaskDeliverableRow {
  return { ...row, summary: decodePostgresText(row.summary) }
}

function decodeEventRow(row: TaskEventRow): TaskEventRow {
  return { ...row, data_json: decodePostgresJson(normalizeJson(row.data_json)) }
}

function decodeMemoryEntryRow(row: MemoryEntryRow): MemoryEntryRow {
  return {
    ...row,
    title: decodePostgresText(row.title),
    hook: decodePostgresText(row.hook),
    body: decodePostgresText(row.body)
  }
}

function decodeMemoryProposalRow(row: MemoryProposalRow): MemoryProposalRow {
  return {
    ...row,
    title: row.title === null ? null : decodePostgresText(row.title),
    hook: row.hook === null ? null : decodePostgresText(row.hook),
    body: row.body === null ? null : decodePostgresText(row.body),
    reason: row.reason === null ? null : decodePostgresText(row.reason)
  }
}

interface LlmCallRow {
  id: string
  conv_id: string
  turn_id: string
  node_id: string
  parent_node_id: string | null
  subagent_type: string | null
  task_description: string | null
  seq: string | number
  model: string
  input_tokens: string | number
  output_tokens: string | number
  cache_read_tokens: string | number
  cache_write_tokens: string | number
  cost_usd: string | number | null
  input_preview: string | null
  output_preview: string | null
  created_at: Date | string
}

function decodeLlmCallRow(row: LlmCallRow): LlmCallRow {
  return {
    ...row,
    task_description: row.task_description === null ? null : decodePostgresText(row.task_description),
    input_preview: row.input_preview === null ? null : decodePostgresText(row.input_preview),
    output_preview: row.output_preview === null ? null : decodePostgresText(row.output_preview)
  }
}

function llmCallFromRow(row: LlmCallRow): LlmCall {
  return {
    id: row.id,
    convId: row.conv_id,
    turnId: row.turn_id,
    nodeId: row.node_id,
    parentNodeId: row.parent_node_id,
    subagentType: row.subagent_type,
    taskDescription: row.task_description,
    seq: Number(row.seq),
    model: row.model,
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
    cacheReadTokens: Number(row.cache_read_tokens),
    cacheWriteTokens: Number(row.cache_write_tokens),
    costUsd: row.cost_usd === null ? null : Number(row.cost_usd),
    inputPreview: row.input_preview,
    outputPreview: row.output_preview,
    createdAt: iso(row.created_at)
  }
}

interface LlmUsageTotalRow {
  conv_id: string
  day: string
  model: string
  subagent_type: string
  sum_input: string | number
  sum_output: string | number
  sum_cache_read: string | number
  sum_cache_write: string | number
  sum_cost: string | number | null
  call_count: string | number
}

function llmUsageTotalFromRow(row: LlmUsageTotalRow): LlmUsageTotal {
  return {
    convId: row.conv_id,
    day: row.day,
    model: row.model,
    subagentType: row.subagent_type === '' ? null : row.subagent_type,
    sumInput: Number(row.sum_input),
    sumOutput: Number(row.sum_output),
    sumCacheRead: Number(row.sum_cache_read),
    sumCacheWrite: Number(row.sum_cache_write),
    sumCost: row.sum_cost === null ? null : Number(row.sum_cost),
    callCount: Number(row.call_count)
  }
}

interface KvRow {
  key: string
  value_text: string
  revision: string | number
  content_hash: string
  updated_at: Date | string
}
interface ConversationRow {
  conversation_id: string
  payload: ConversationRecord
  revision: string | number
  content_hash: string
  created_at: Date | string
  updated_at: Date | string
  deleted_at: Date | string | null
  device_state?: ConversationRecord | null
  project_path?: string | null
  /** A pasta do projeto em outro PC, quando este não tem a dele (só leitura, nunca gravado). */
  remote_path?: string | null
}
type ConversationMetaRow = Omit<ConversationRow, 'payload' | 'device_state' | 'project_path' | 'remote_path'>
const CONVERSATION_META_COLUMNS = 'conversation_id, revision, content_hash, created_at, updated_at, deleted_at'

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}
function conversationWriteResult(row: ConversationMetaRow): ConversationWriteResult {
  return {
    id: row.conversation_id,
    revision: Number(row.revision),
    contentHash: row.content_hash,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {})
  }
}
function kv(row: KvRow, scope: KvAddress['scope']): VersionedKv {
  return {
    scope,
    key: row.key,
    value: decodePostgresText(row.value_text),
    revision: Number(row.revision),
    contentHash: row.content_hash,
    updatedAt: iso(row.updated_at)
  }
}

function conversation(row: ConversationRow): VersionedConversation {
  // As colunas jsonb já chegam como JSON puro do driver: não precisam de normalizeJson.
  const deviceState = decodePostgresJson((row.device_state ?? {}) as JsonValue) as ConversationRecord
  const payload = decodePostgresJson(row.payload as JsonValue) as ConversationRecord
  return {
    id: row.conversation_id,
    payload: {
      ...mergeDeviceState(payload, deviceState),
      cwd: typeof row.project_path === 'string'
        ? row.project_path
        : typeof deviceState.cwd === 'string' ? deviceState.cwd : '',
      // Conversa de projeto sem pasta neste PC: a barra lateral mostra de qual pasta ela é no outro.
      ...(typeof row.remote_path === 'string' && row.remote_path ? { remotePath: row.remote_path } : {})
    },
    revision: Number(row.revision),
    contentHash: row.content_hash,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.deleted_at ? { deletedAt: iso(row.deleted_at) } : {})
  }
}

function splitConversationPayload(payload: ConversationRecord): {
  shared: ConversationRecord
  device: ConversationRecord
} {
  // cwd, draft e draftMedia: estado deste dispositivo (ver conversationScope.ts).
  const { shared, device } = splitDeviceFields(payload)
  return { shared, device: device as ConversationRecord }
}

async function transaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let discard: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    discard = await rollbackOrDiscard(client, error)
    throw error
  } finally {
    client.release(discard)
  }
}

export class PostgresRepository implements PersistenceRepository {
  readonly backend = 'postgres' as const
  private readonly handlers = new Set<RepositoryChangeHandler>()
  private readonly feed: PostgresChangeFeed
  private readonly changeLogPruner: ChangeLogPruner
  private readonly tokenUsagePruner: TokenUsagePruner
  private readonly contextBlobPruner: ContextBlobPruner
  private readonly boardPrintPruner: BoardPrintPruner
  private initialized = false
  /** A coluna `board_items.parent_id` existe neste banco (ver postgresBoardParent.ts). */
  private boardParent = false
  /** A coluna `board_items.po_user_action` existe neste banco (idem). */
  private boardUserAction = false
  /** A coluna `board_items.po_reply_kind` existe neste banco (idem). */
  private boardReplyKind = false
  private boardPedido = false
  /** A tabela `board_item_prints` existe neste banco (ver postgresBoardPrints.ts). */
  private boardPrints = false
  private originReader: ConversationOriginReader | null = null
  /** As tabelas `tarefas` e `tarefa_rodadas` existem neste banco (ver postgresTarefas.ts). */
  private tarefas = false

  constructor(
    private readonly pool: Pool,
    listenerConfig: ClientConfig,
    private readonly installationId: string,
    private readonly appVersion: string,
    onOffline: (error: unknown) => void = () => undefined
  ) {
    this.feed = new PostgresChangeFeed(
      listenerConfig,
      installationId,
      (changes) => this.emit(changes),
      onOffline
    )
    // Manutenção, não uma operação do usuário: uma falha aqui só loga, nunca
    // derruba a conexão (ver changeLogPruner.ts).
    this.changeLogPruner = new ChangeLogPruner(this.pool, (error) =>
      console.error('[postgres] falha ao podar change_log:', error)
    )
    // Mesma lógica: manutenção, não uma operação do usuário (ver tokenUsagePruner.ts).
    this.tokenUsagePruner = new TokenUsagePruner(
      {
        // Em lotes, cada um bem dentro do statement_timeout (ver pruneInBatches).
        deleteLlmCallsOlderThan: async (days) => {
          await pruneInBatches(async (limit) => {
            const result = await this.pool.query(
              `DELETE FROM llm_calls WHERE id IN (
                 SELECT id FROM llm_calls WHERE created_at < now() - make_interval(days => $1) LIMIT $2)`,
              [days, limit]
            )
            return result.rowCount ?? 0
          })
        }
      },
      (error) => console.error('[postgres] falha ao podar llm_calls:', error)
    )
    this.contextBlobPruner = new ContextBlobPruner(this, (error) =>
      console.error('[postgres] falha ao podar context_blob:', error)
    )
    this.boardPrintPruner = new BoardPrintPruner(this, (error) =>
      console.error('[postgres] falha ao podar board_item_prints:', error)
    )
  }

  async initialize(): Promise<void> {
    await transaction(this.pool, async (client) => {
      await client.query(
        `INSERT INTO installations(installation_id, app_version)
         VALUES($1, $2)
         ON CONFLICT(installation_id) DO UPDATE SET app_version = EXCLUDED.app_version, last_seen_at = clock_timestamp()`,
        [this.installationId, this.appVersion]
      )
      // A single Electron main process owns an installation. If it restarted
      // during a storage transition, its old in-memory tokens no longer exist
      // and must not block the first renderer autosave for another 60 seconds.
      await client.query(
        `UPDATE conversation_leases SET heartbeat_at = clock_timestamp(), expires_at = clock_timestamp()
         WHERE owner_installation_id = $1 AND expires_at > clock_timestamp()`,
        [this.installationId]
      )
    })
    this.boardParent = await ensurePostgresBoardParent(this.pool)
    this.boardUserAction = await ensurePostgresBoardUserAction(this.pool)
    // O controle só existe junto da ação: sem a coluna da ação, nem tenta.
    this.boardReplyKind = this.boardUserAction && (await ensurePostgresBoardReplyKind(this.pool))
    this.boardPedido = await ensurePostgresBoardPedido(this.pool)
    this.boardPrints = await ensurePostgresBoardPrints(this.pool)
    this.tarefas = await pgTarefas.ensurePostgresTarefas(this.pool)
    await this.feed.start()
    this.changeLogPruner.start()
    this.tokenUsagePruner.start()
    this.contextBlobPruner.start()
    if (this.boardPrints) this.boardPrintPruner.start()
    this.initialized = true
  }

  /** As colunas lidas do quadro: cada aditiva só quando ela existe. */
  private boardColumns(): string {
    return boardSelectColumns(this.boardParent, this.boardUserAction, this.boardReplyKind, this.boardPedido)
  }

  async close(): Promise<void> {
    this.initialized = false
    this.handlers.clear()
    this.changeLogPruner.stop()
    this.tokenUsagePruner.stop()
    this.contextBlobPruner.stop()
    this.boardPrintPruner.stop()
    await this.feed.close()
    await this.pool.end()
  }

  async loadTransferRecords(): Promise<TransferRecords> {
    this.assertInitialized()
    const client = await this.pool.connect()
    let discard: Error | undefined
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
      await lockPostgresTransferRecords(client)
      const records = await readPostgresTransferRecords(client)
      const snapshot = prepareTransferRecords(records, await postgresTransferClock(client))
      await client.query('COMMIT')
      return snapshot
    } catch (error) {
      discard = await rollbackOrDiscard(client, error)
      throw error
    } finally {
      client.release(discard)
    }
  }

  async loadSnapshot(): Promise<ApplicationSnapshot> {
    const [global, device, conversations] = await Promise.all([
      this.pool.query<KvRow>('SELECT key, value_text, revision, content_hash, updated_at FROM global_kv ORDER BY key'),
      this.pool.query<KvRow>(
        `SELECT key, value_text, revision, content_hash, updated_at FROM device_kv
         WHERE installation_id = $1 ORDER BY key`,
        [this.installationId]
      ),
      this.loadConversations()
    ])
    const values = [...global.rows.map((row) => kv(row, 'global')), ...device.rows.map((row) => kv(row, 'device'))]
    const rawConfig = values.find((entry) => entry.scope === 'device' && entry.key === 'config')?.value ?? null
    return {
      backend: this.backend,
      config: parseStoredAppConfig(rawConfig),
      kv: values,
      conversations,
      watermark: this.watermark(values, conversations)
    }
  }

  async verifyReadable(): Promise<void> {
    this.assertInitialized()
    // Uma linha de cada tabela que o boot depende: prova conexão, schema e
    // permissão de leitura sem trazer payload nenhum.
    await Promise.all([
      this.pool.query('SELECT 1 FROM global_kv LIMIT 1'),
      this.pool.query('SELECT 1 FROM device_kv WHERE installation_id = $1 LIMIT 1', [this.installationId]),
      this.pool.query('SELECT 1 FROM conversations LIMIT 1')
    ])
  }

  async getKv(address: KvAddress): Promise<VersionedKv | null> {
    this.assertInitialized()
    const result =
      address.scope === 'global'
        ? await this.pool.query<KvRow>(
            'SELECT key, value_text, revision, content_hash, updated_at FROM global_kv WHERE key = $1',
            [address.key]
          )
        : await this.pool.query<KvRow>(
            `SELECT key, value_text, revision, content_hash, updated_at FROM device_kv
             WHERE installation_id = $1 AND key = $2`,
            [this.installationId, address.key]
          )
    return result.rows[0] ? kv(result.rows[0], address.scope) : null
  }

  async getKvMany(scope: KvScope, keys: string[]): Promise<VersionedKv[]> {
    this.assertInitialized()
    if (!keys.length) return []
    const result =
      scope === 'global'
        ? await this.pool.query<KvRow>(
            `SELECT key, value_text, revision, content_hash, updated_at FROM global_kv
             WHERE key = ANY($1::text[])`,
            [keys]
          )
        : await this.pool.query<KvRow>(
            `SELECT key, value_text, revision, content_hash, updated_at FROM device_kv
             WHERE installation_id = $1 AND key = ANY($2::text[])`,
            [this.installationId, keys]
          )
    return result.rows.map((row) => kv(row, scope))
  }

  async setKv(write: KvWrite): Promise<VersionedKv> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const address: KvAddress = { scope: write.scope, key: write.key }
      const current =
        write.scope === 'global'
          ? await client.query<KvRow>('SELECT * FROM global_kv WHERE key = $1 FOR UPDATE', [write.key])
          : await client.query<KvRow>(
              'SELECT * FROM device_kv WHERE installation_id = $1 AND key = $2 FOR UPDATE',
              [this.installationId, write.key]
            )
      this.assertRevision(write.expectedRevision, current.rows[0]?.revision, `KV ${write.scope}:${write.key}`)
      const revision = Number(current.rows[0]?.revision ?? 0) + 1
      const contentHash = hashText(write.value)
      const result =
        write.scope === 'global'
          ? await client.query<KvRow>(
              `INSERT INTO global_kv(key, value_text, revision, content_hash, updated_by)
               VALUES($1, $2, $3, $4, $5)
               ON CONFLICT(key) DO UPDATE SET value_text = EXCLUDED.value_text, revision = EXCLUDED.revision,
                 content_hash = EXCLUDED.content_hash, updated_at = clock_timestamp(), updated_by = EXCLUDED.updated_by
               RETURNING key, value_text, revision, content_hash, updated_at`,
              [write.key, encodePostgresText(write.value), revision, contentHash, this.installationId]
            )
          : await client.query<KvRow>(
              `INSERT INTO device_kv(installation_id, key, value_text, revision, content_hash)
               VALUES($1, $2, $3, $4, $5)
               ON CONFLICT(installation_id, key) DO UPDATE SET value_text = EXCLUDED.value_text,
                 revision = EXCLUDED.revision, content_hash = EXCLUDED.content_hash, updated_at = clock_timestamp()
               RETURNING key, value_text, revision, content_hash, updated_at`,
              [this.installationId, write.key, encodePostgresText(write.value), revision, contentHash]
            )
      return kv(result.rows[0], address.scope)
    })
  }

  async loadConversations(options?: ConversationQuery): Promise<VersionedConversation[]> {
    this.assertInitialized()
    if (options?.ids && options.ids.length === 0) return []
    if (options?.cwds && options.cwds.length === 0) return []
    // The folder a conversation belongs to ON THIS DEVICE — same rule `conversation()`
    // applies to the row: the project's local path, else the device-state cwd.
    const cwdExpr = "COALESCE(pd.local_path, s.state->>'cwd', '')"
    const liveOnly =
      !options?.includeDeleted ||
      options.perProject !== undefined ||
      options.cwd !== undefined ||
      options.cwds !== undefined
    const params: unknown[] = [this.installationId]
    const clauses: string[] = []
    if (liveOnly) clauses.push('c.deleted_at IS NULL')
    if (options?.cwd !== undefined) {
      params.push(options.cwd)
      clauses.push(`${cwdExpr} = $${params.length}`)
    }
    if (options?.cwds !== undefined) {
      params.push(options.cwds)
      clauses.push(`${cwdExpr} = ANY($${params.length}::text[])`)
    }
    // A Central não tem pasta (cwd vazio) e é carregada à parte: fora do filtro por pasta e da contagem,
    // senão cairia no grupo "Outro PC" (conversas de projetos sem pasta neste PC).
    if (options?.cwd !== undefined || options?.cwds !== undefined) {
      params.push(CENTRAL_ID)
      clauses.push(`c.conversation_id <> $${params.length}`)
    }
    if (options?.ids) {
      params.push(options.ids)
      clauses.push(`c.conversation_id = ANY($${params.length}::text[])`)
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const payload = options?.digest ? `${CONVERSATION_DIGEST_SQL} AS payload` : 'c.payload'
    const columns = `c.conversation_id, ${payload}, c.revision, c.content_hash, c.created_at, c.updated_at,
         c.deleted_at, s.state AS device_state, pd.local_path AS project_path,
         CASE WHEN pd.local_path IS NULL THEN (
           SELECT o.local_path FROM project_devices o
            WHERE o.project_id = c.project_id AND o.installation_id <> $1
            ORDER BY o.updated_at DESC LIMIT 1
         ) END AS remote_path`
    const joins = `FROM conversations c
       LEFT JOIN conversation_device_state s ON s.conversation_id = c.conversation_id AND s.installation_id = $1
       LEFT JOIN project_devices pd ON pd.project_id = c.project_id AND pd.installation_id = $1`
    if (options?.perProject !== undefined) {
      // DUAS consultas de propósito, e é a diferença entre abrir em segundos e
      // abrir em dezenas deles.
      //
      // A partição é por `COALESCE(pd.local_path, s.state->>'cwd', '')`, uma
      // expressão sobre TRÊS tabelas — nenhum índice pode cobri-la, então o
      // ROW_NUMBER() só sai de um Sort do resultado já juntado. Com `payload` na
      // lista do subselect, esse Sort carrega o payload junto: o servidor
      // "destoasta" a conversa inteira de TODA linha candidata (megabytes cada)
      // e derrama em arquivo temporário, só para depois jogar fora tudo que não
      // é uma das N mais recentes. Medido num PostgreSQL remoto: 37,5 s para
      // devolver 2,4 MB — o custo era ler o que seria descartado.
      //
      // Passo 1 roda a mesma janela sem payload nenhum (linhas minúsculas);
      // passo 2 busca só os ids escolhidos, pela chave primária.
      params.push(Math.max(1, Math.floor(options.perProject)))
      const ranked = await this.pool.query<{ conversation_id: string }>(
        `SELECT conversation_id FROM (
           SELECT c.conversation_id,
                  ROW_NUMBER() OVER (PARTITION BY ${cwdExpr} ORDER BY c.updated_at DESC, c.conversation_id) AS rn
           ${joins} ${where}
         ) q WHERE q.rn <= $${params.length}`,
        params
      )
      if (!ranked.rowCount) return []
      const result = await this.pool.query<ConversationRow>(
        `SELECT ${columns} ${joins}
         WHERE c.conversation_id = ANY($2::text[])
         ORDER BY c.updated_at DESC, c.conversation_id`,
        [this.installationId, ranked.rows.map((row) => row.conversation_id)]
      )
      return mapBreathing(result.rows, conversation)
    }
    const sql = `SELECT ${columns} ${joins} ${where} ORDER BY c.updated_at DESC, c.conversation_id`
    const result = await this.pool.query<ConversationRow>(sql, params)
    return mapBreathing(result.rows, conversation)
  }

  async countConversationsByProject(): Promise<ProjectConversationCount[]> {
    this.assertInitialized()
    const result = await this.pool.query<{ cwd: string; total: string | number; updated_at: Date | string }>(
      `SELECT COALESCE(pd.local_path, s.state->>'cwd', '') AS cwd, COUNT(*) AS total,
              MAX(c.updated_at) AS updated_at
       FROM conversations c
       LEFT JOIN conversation_device_state s ON s.conversation_id = c.conversation_id AND s.installation_id = $1
       LEFT JOIN project_devices pd ON pd.project_id = c.project_id AND pd.installation_id = $1
       WHERE c.deleted_at IS NULL AND c.conversation_id <> $2
       GROUP BY 1`,
      [this.installationId, CENTRAL_ID]
    )
    return result.rows.map((row) => ({
      cwd: row.cwd,
      total: Number(row.total),
      updatedAt: row.updated_at ? iso(row.updated_at) : new Date(0).toISOString()
    }))
  }

  conversationOrigins(ids: readonly string[]): Promise<ConversationOrigins> {
    this.assertInitialized()
    this.originReader ??= new ConversationOriginReader(this.pool, this.installationId, hostname())
    return this.originReader.read(ids)
  }

  /** O projeto guarda uma pasta só por repositório; aqui vale a pasta que a conversa usa neste PC. */
  async countConversationsByFolder(): Promise<ProjectConversationCount[]> {
    this.assertInitialized()
    const result = await this.pool.query<{ cwd: string; total: string | number; updated_at: Date | string }>(
      `SELECT COALESCE(NULLIF(s.state->>'cwd', ''), pd.local_path, '') AS cwd, COUNT(*) AS total,
              MAX(c.updated_at) AS updated_at
       FROM conversations c
       LEFT JOIN conversation_device_state s ON s.conversation_id = c.conversation_id AND s.installation_id = $1
       LEFT JOIN project_devices pd ON pd.project_id = c.project_id AND pd.installation_id = $1
       WHERE c.deleted_at IS NULL AND c.conversation_id <> $2
       GROUP BY 1`,
      [this.installationId, CENTRAL_ID]
    )
    return result.rows.map((row) => ({
      cwd: row.cwd,
      total: Number(row.total),
      updatedAt: row.updated_at ? iso(row.updated_at) : new Date(0).toISOString()
    }))
  }

  async upsertConversation(write: ConversationWrite): Promise<VersionedConversation> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      await this.assertFence(client, write.id, write.lease)
      const current = await client.query<ConversationRow>(
        'SELECT * FROM conversations WHERE conversation_id = $1 FOR UPDATE',
        [write.id]
      )
      this.assertRevision(write.expectedRevision, current.rows[0]?.revision, `Conversa ${write.id}`)
      const payload = normalizeJson(write.payload)
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload) || payload.id !== write.id) {
        throw new StorageError('INVALID_PERSISTED_DATA', 'Payload de conversa inválido.')
      }
      const { shared, device } = splitConversationPayload(payload as ConversationRecord)
      const projectId = await this.writeProjectMapping(
        client,
        {
          projectId: typeof shared.projectId === 'string' ? shared.projectId : '',
          signature: typeof shared.projectSignature === 'string' ? shared.projectSignature : '',
          remoteGit: typeof shared.projectRemoteGit === 'string' ? shared.projectRemoteGit : null
        },
        typeof device.cwd === 'string' ? device.cwd : ''
      )
      const normalizedShared = normalizeJson(shared)
      const contentHash = hashJson(normalizedShared)
      const existing = current.rows[0]
      if (existing && existing.content_hash === contentHash && !existing.deleted_at) {
        await this.writeDeviceConversationState(client, write.id, device)
        return conversation({ ...existing, device_state: device })
      }
      const revision = Number(existing?.revision ?? 0) + 1
      const result = await client.query<ConversationRow>(
        `INSERT INTO conversations(conversation_id, project_id, payload, revision, content_hash, updated_by)
         VALUES($1, $2, $3, $4, $5, $6)
         ON CONFLICT(conversation_id) DO UPDATE SET payload = EXCLUDED.payload, revision = EXCLUDED.revision,
           project_id = EXCLUDED.project_id,
           content_hash = EXCLUDED.content_hash, updated_at = clock_timestamp(), deleted_at = NULL,
           updated_by = EXCLUDED.updated_by
         RETURNING conversation_id, payload, revision, content_hash, created_at, updated_at, deleted_at`,
        [write.id, projectId, encodePostgresJsonParam(normalizedShared), revision, contentHash, this.installationId]
      )
      await this.writeDeviceConversationState(client, write.id, device)
      return conversation({ ...result.rows[0], device_state: device })
    })
  }

  readonly conversationHashScope = 'shared' as const

  async writeConversation(write: PreparedConversationWrite): Promise<ConversationWriteResult> {
    this.assertInitialized()
    const { prepared } = write
    return transaction(this.pool, async (client) => {
      await this.assertFence(client, write.id, write.lease)
      // Só os metadados: o payload atual (megabytes) não precisa vir do banco.
      const current = await client.query<ConversationMetaRow>(
        `SELECT ${CONVERSATION_META_COLUMNS} FROM conversations WHERE conversation_id = $1 FOR UPDATE`,
        [write.id]
      )
      const existing = current.rows[0]
      this.assertRevision(write.expectedRevision, existing?.revision, `Conversa ${write.id}`)
      const projectId = await this.writeProjectMapping(client, prepared.project, prepared.cwd)
      let row = existing
      if (!existing || existing.content_hash !== prepared.contentHash || existing.deleted_at) {
        const result = await client.query<ConversationMetaRow>(
          `INSERT INTO conversations(conversation_id, project_id, payload, revision, content_hash, updated_by)
           VALUES($1, $2, $3, $4, $5, $6)
           ON CONFLICT(conversation_id) DO UPDATE SET payload = EXCLUDED.payload, revision = EXCLUDED.revision,
             project_id = EXCLUDED.project_id,
             content_hash = EXCLUDED.content_hash, updated_at = clock_timestamp(), deleted_at = NULL,
             updated_by = EXCLUDED.updated_by
           RETURNING ${CONVERSATION_META_COLUMNS}`,
          [write.id, projectId, prepared.sharedParam, Number(existing?.revision ?? 0) + 1, prepared.contentHash, this.installationId]
        )
        row = result.rows[0]
      }
      await this.writeDeviceStateParam(client, write.id, prepared.deviceParam)
      return conversationWriteResult(row)
    })
  }

  async deleteConversation(input: ConversationDelete): Promise<VersionedConversation> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      await this.assertFence(client, input.id, input.lease)
      const current = await client.query<ConversationRow>(
        'SELECT * FROM conversations WHERE conversation_id = $1 FOR UPDATE',
        [input.id]
      )
      if (!current.rows[0]) throw new StorageError('REVISION_CONFLICT', `Conversa ${input.id} não existe.`)
      this.assertRevision(input.expectedRevision, current.rows[0].revision, `Conversa ${input.id}`)
      const result = await client.query<ConversationRow>(
        `UPDATE conversations SET revision = revision + 1, updated_at = clock_timestamp(),
           deleted_at = clock_timestamp(), updated_by = $2 WHERE conversation_id = $1
         RETURNING conversation_id, payload, revision, content_hash, created_at, updated_at, deleted_at`,
        [input.id, this.installationId]
      )
      // Na mesma transação: o histórico do contexto não sobrevive à conversa.
      await deletePostgresContextTurns(client, input.id)
      return conversation(result.rows[0])
    })
  }

  async replaceAllConversations(records: ConversationRecord[]): Promise<void> {
    const current = await this.loadConversations({ includeDeleted: true })
    const byId = new Map(current.map((entry) => [entry.id, entry]))
    const seen = new Set<string>()
    for (const payload of records) {
      const id = typeof payload.id === 'string' ? payload.id.trim() : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      await this.upsertConversation({
        id,
        payload,
        ...(byId.has(id) ? { expectedRevision: byId.get(id)!.revision } : {})
      })
    }
    for (const entry of current) {
      if (!entry.deletedAt && !seen.has(entry.id)) {
        await this.deleteConversation({ id: entry.id, expectedRevision: entry.revision })
      }
    }
  }

  async readExportSnapshot(): Promise<ExportSnapshot> {
    const conversations = await this.loadConversations()
    return {
      backend: this.backend,
      conversations: conversations.map((entry) => entry.payload),
      watermark: this.watermark([], conversations)
    }
  }

  createSessionStore(conversationId: string): SessionStore {
    return createPostgresSessionStore(this.pool, conversationId)
  }

  createSessionReplayStore(conversationId: string): SessionStore {
    return createPostgresSessionStore(this.pool, conversationId, { replay: true })
  }

  async sessionResumeReady(conversationId: string, sessionId: string): Promise<boolean> {
    const result = await this.pool.query<{ resume_ready: boolean }>(
      'SELECT resume_ready FROM sdk_sessions WHERE conversation_id = $1 AND session_id = $2',
      [conversationId, sessionId]
    )
    return result.rows[0]?.resume_ready === true
  }

  async markSessionResumeReady(
    conversationId: string,
    sessionId: string,
    ready: boolean,
    verifiedHash?: string
  ): Promise<void> {
    const result = await this.pool.query(
      `UPDATE sdk_sessions SET resume_ready = $3, verified_hash = $4, mtime_ms = GREATEST(mtime_ms, $5)
       WHERE conversation_id = $1 AND session_id = $2`,
      [conversationId, sessionId, ready, verifiedHash ?? null, Date.now()]
    )
    if (!result.rowCount) throw new StorageError('SESSION_HANDOFF_INCOMPLETE', 'A sessão ainda não foi espelhada.')
  }

  async acquireConversationLease(conversationId: string): Promise<ConversationLease> {
    return transaction(this.pool, async (client) => {
      const current = await client.query<{
        owner_installation_id: string
        token: string
        fencing_epoch: string | number
        expires_at: Date | string
        valid: boolean
      }>(
        `SELECT owner_installation_id, token, fencing_epoch, expires_at, expires_at > clock_timestamp() AS valid
         FROM conversation_leases WHERE conversation_id = $1 FOR UPDATE`,
        [conversationId]
      )
      // Only ANOTHER installation blocks us. A live lease owned by this same
      // installation is our own orphan — the previous process died before it
      // could release it — and refusing it would lock the conversation out of
      // its own machine until the lease expired.
      if (current.rows[0]?.valid && current.rows[0].owner_installation_id !== this.installationId) {
        throw new StorageError('LEASE_HELD_BY_OTHER_DEVICE', 'Esta conversa já possui um writer ativo.')
      }
      const fencingEpoch = Number(current.rows[0]?.fencing_epoch ?? 0) + 1
      const token = randomUUID()
      const result = await client.query<{ expires_at: Date | string }>(
        `INSERT INTO conversation_leases(
           conversation_id, owner_installation_id, token, fencing_epoch, expires_at
         ) VALUES($1, $2, $3, $4, clock_timestamp() + interval '60 seconds')
         ON CONFLICT(conversation_id) DO UPDATE SET owner_installation_id = EXCLUDED.owner_installation_id,
           token = EXCLUDED.token, fencing_epoch = EXCLUDED.fencing_epoch,
           acquired_at = clock_timestamp(), heartbeat_at = clock_timestamp(), expires_at = EXCLUDED.expires_at
         RETURNING expires_at`,
        [conversationId, this.installationId, token, fencingEpoch]
      )
      return {
        conversationId,
        ownerInstallationId: this.installationId,
        token,
        fencingEpoch,
        expiresAt: iso(result.rows[0].expires_at)
      }
    })
  }

  async renewConversationLease(lease: ConversationLease): Promise<ConversationLease> {
    // Teto curto: o batimento é a cada 20s e o lease vence em 60s; uma renovação
    // presa por 130s (o teto geral) seguraria a vaga à toa. Cada consulta leva
    // POSTGRES_CALL_TIMEOUT_MS e a transação um lock_timeout menor, para uma
    // espera pela linha do lease terminar com o erro do servidor, não do cliente.
    const result = await hotPathTransaction(this.pool, (query) =>
      query<{ expires_at: Date | string }>(
        `UPDATE conversation_leases SET heartbeat_at = clock_timestamp(), expires_at = clock_timestamp() + interval '60 seconds'
         WHERE conversation_id = $1 AND owner_installation_id = $2 AND token = $3 AND fencing_epoch = $4
         RETURNING expires_at`,
        [lease.conversationId, this.installationId, lease.token, lease.fencingEpoch]
      )
    )
    if (!result.rowCount) throw new StorageError('LEASE_HELD_BY_OTHER_DEVICE', 'O lease não pertence mais a esta instalação.')
    return { ...lease, expiresAt: iso(result.rows[0].expires_at) }
  }

  async releaseConversationLease(lease: ConversationLease): Promise<void> {
    await this.pool.query(
      `UPDATE conversation_leases SET heartbeat_at = clock_timestamp(), expires_at = clock_timestamp()
       WHERE conversation_id = $1 AND owner_installation_id = $2 AND token = $3 AND fencing_epoch = $4`,
      [lease.conversationId, this.installationId, lease.token, lease.fencingEpoch]
    )
  }

  // -------------------------------------------------------------------------
  // Task ledger. Each mutation is one transaction that locks the task row
  // (FOR UPDATE), checks fence + state machine and appends its task_events row;
  // the trigger on task_events fans the change out to other installations.
  // -------------------------------------------------------------------------

  async createTask(input: TaskCreate): Promise<Task> {
    this.assertInitialized()
    const create = normalizeTaskCreate(input)
    return transaction(this.pool, async (client) => {
      if (create.parentTaskId) {
        const parent = await client.query('SELECT 1 FROM tasks WHERE id = $1', [create.parentTaskId])
        if (!parent.rowCount) {
          throw new StorageError('INVALID_PERSISTED_DATA', `Tarefa-mãe ${create.parentTaskId} não existe.`)
        }
      }
      const existing = await client.query('SELECT 1 FROM tasks WHERE id = $1', [create.id])
      if (existing.rowCount) throw new StorageError('REVISION_CONFLICT', `Tarefa ${create.id} já existe.`)
      await client.query(
        `INSERT INTO tasks(id, conversation_id, project_cwd, title, goal, acceptance_json, status, write_scope_json,
           parent_task_id, max_attempts, updated_by)
         VALUES($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10)`,
        [
          create.id,
          create.conversationId,
          create.projectCwd,
          encodePostgresText(create.title),
          encodePostgresText(create.goal),
          encodePostgresJsonParam(create.acceptance),
          encodePostgresJsonParam(normalizeJson(create.writeScope)),
          create.parentTaskId,
          create.maxAttempts,
          this.installationId
        ]
      )
      await this.insertTaskEvent(client, create.id, null, 'created', { title: create.title })
      return this.requireTask(client, create.id)
    })
  }

  async recordProjectIdentity(row: {
    projectCwd: string
    projectId: string
    signature: string
  }): Promise<void> {
    this.assertInitialized()
    await this.pool.query(
      `INSERT INTO task_project_identity(project_cwd, project_id, signature, updated_at)
       VALUES($1, $2, $3, clock_timestamp())
       ON CONFLICT (project_cwd) DO UPDATE SET
         project_id = EXCLUDED.project_id,
         signature = EXCLUDED.signature,
         updated_at = clock_timestamp()`,
      [row.projectCwd, row.projectId, row.signature]
    )
  }

  async projectCwdsForIdentity(projectId: string): Promise<string[]> {
    this.assertInitialized()
    const result = await this.pool.query<{ project_cwd: string }>(
      'SELECT project_cwd FROM task_project_identity WHERE project_id = $1 ORDER BY project_cwd',
      [projectId]
    )
    return result.rows.map((row) => String(row.project_cwd))
  }

  // `task_id` é PK: vincular de novo é upsert (reaponta o cartão), não é
  // rejeitado. Um vínculo obsoleto (ex.: o executor recriou o cartão) não
  // pode travar a tarefa para sempre.
  async linkTaskToBoardItem(input: TaskBoardLinkWrite): Promise<void> {
    this.assertInitialized()
    await this.pool.query(
      `INSERT INTO task_board_links(task_id, board_item_id, linked_by, created_at)
       VALUES($1, $2, $3, clock_timestamp())
       ON CONFLICT (task_id) DO UPDATE SET
         board_item_id = EXCLUDED.board_item_id,
         linked_by = EXCLUDED.linked_by,
         created_at = clock_timestamp()`,
      [input.taskId, input.boardItemId, input.linkedBy]
    )
  }

  async boardItemIdsForTasks(taskIds: string[]): Promise<Map<string, string>> {
    if (taskIds.length === 0) return new Map()
    this.assertInitialized()
    const result = await this.pool.query<{ task_id: string; board_item_id: string }>(
      'SELECT task_id, board_item_id FROM task_board_links WHERE task_id = ANY($1)',
      [taskIds]
    )
    return new Map(result.rows.map((row) => [String(row.task_id), String(row.board_item_id)]))
  }

  // -------------------------------------------------------------------------
  // Quadro de tarefas (board_items). O que muda aqui em relação ao SQLite não é
  // o contrato, é a concorrência: a sincronização do snapshot roda numa
  // transação só, então dois PCs observando a MESMA conversa não intercalam
  // escrita pela metade.
  // -------------------------------------------------------------------------

  async syncBoardItems(input: BoardSyncInput): Promise<BoardItem[]> {
    this.assertInitialized()
    const items = normalizeSourceItems(input.items)
    // Snapshot vazio nunca apaga o quadro — ver o comentário do contrato em
    // `BoardSyncInput`: "nunca usou tarefas" é indistinguível de "ficou vazio".
    if (items.length === 0) {
      return this.listBoardItems({ projectIds: [input.projectId], conversationId: input.conversationId })
    }
    await transaction(this.pool, async (client) => {
      for (const item of items) {
        const id = boardItemId(input.conversationId, item.sourceId)
        // Lê o cartão travado antes de escrever, em vez de decidir tudo num
        // `ON CONFLICT ... WHERE`: o que muda e o que a mudança faz com a
        // camada do PO é `planBoardSourceSync`, a MESMA função que o SQLite
        // usa. Traduzida para SQL aqui, a regra viraria uma segunda versão,
        // livre para divergir entre os dois backends sem quebrar teste nenhum.
        // O custo é uma consulta a mais por cartão, dentro da transação que já
        // existia — o snapshot de um plano tem dezenas de linhas, não milhões.
        const locked = await client.query<BoardItemRow>(
          `SELECT ${this.boardColumns()} FROM board_items WHERE id = $1 FOR UPDATE`,
          [id]
        )
        const current = locked.rows[0]
        if (!current) {
          await client.query(
            `INSERT INTO board_items(id, project_id, project_cwd, conversation_id, origin, source_id,
               source_title, source_status, active_form, seq)
             VALUES($1, $2, $3, $4, 'agent', $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO NOTHING`,
            [
              id,
              input.projectId,
              input.projectCwd,
              input.conversationId,
              item.sourceId,
              encodePostgresText(item.title),
              item.status,
              item.activeForm === null ? null : encodePostgresText(item.activeForm),
              item.seq
            ]
          )
          await this.logBoardEvent(client, { boardItemId: id, kind: 'created', actor: 'agent', toStatus: item.status })
          continue
        }
        // Compara contra a linha DECODIFICADA: o texto é gravado escapado, e
        // comparar o escapado com o cru acharia diferença onde não há.
        const decodedCurrent = decodeBoardRow(current)
        const plan = planBoardSourceSync(decodedCurrent, item, input.projectId)
        if (plan.unchanged) continue
        // `po_title`/`po_note` nem aparecem no UPDATE: a ingestão escreve só a
        // camada do agente, e é isso que impede uma releitura do snapshot de
        // desfazer a correção do PO. O `po_status` é reescrito com o valor já
        // lido sob o `FOR UPDATE` — ou com `NULL`, quando o agente mudou o
        // status e passou a ser ele quem falou por último sobre o estado. A ação
        // do usuário cai junto (só com a coluna presente).
        const clearUserAction =
          plan.clearPoStatus && this.boardUserAction
            ? `, po_user_action = NULL${this.boardReplyKind ? ', po_reply_kind = NULL' : ''}`
            : ''
        await client.query(
          `UPDATE board_items SET
             project_id = $2, project_cwd = $3, source_title = $4, source_status = $5,
             active_form = $6, seq = $7, po_status = $8, po_reason = $9${clearUserAction},
             revision = revision + 1, updated_at = clock_timestamp()
           WHERE id = $1`,
          [
            id,
            input.projectId,
            input.projectCwd,
            encodePostgresText(item.title),
            item.status,
            item.activeForm === null ? null : encodePostgresText(item.activeForm),
            item.seq,
            plan.clearPoStatus ? null : current.po_status,
            plan.clearPoStatus ? null : current.po_reason
          ]
        )
        if (decodedCurrent.source_status !== item.status) {
          await this.logBoardEvent(client, {
            boardItemId: id,
            kind: 'status_changed',
            actor: 'agent',
            fromStatus: decodedCurrent.source_status as BoardItemStatus,
            toStatus: item.status
          })
        }
      }
      const keep = items.map((item) => boardItemId(input.conversationId, item.sourceId))
      // Concluído de OUTRA lista fica (ver `BoardSyncInput.list`).
      await client.query(
        `DELETE FROM board_items
         WHERE conversation_id = $1 AND origin = 'agent' AND NOT (id = ANY($2::text[]))
           AND ($3::text = '' OR left(coalesce(source_id, ''), length($3::text) + 1) = $3::text || ':'
                OR coalesce(po_status, source_status) <> 'completed')`,
        [input.conversationId, keep, input.list ?? '']
      )
    })
    return this.listBoardItems({ projectIds: [input.projectId], conversationId: input.conversationId })
  }

  async listBoardItems(query: BoardQuery): Promise<BoardItem[]> {
    this.assertInitialized()
    // Lista vazia = nenhum projeto, nunca "todos".
    if (!query.projectIds || query.projectIds.length === 0) return []
    const clauses = ['project_id = ANY($1::text[])']
    const params: unknown[] = [query.projectIds]
    if (query.conversationId !== undefined) {
      params.push(query.conversationId)
      clauses.push(`conversation_id = $${params.length}`)
    }
    if (!query.includeDismissed) clauses.push('dismissed_at IS NULL')
    const result = await this.pool.query<BoardItemRow>(
      `SELECT ${this.boardColumns()} FROM board_items WHERE ${clauses.join(' AND ')}`,
      params
    )
    return result.rows.map((row) => boardItemFromRow(decodeBoardRow(row))).sort(compareBoardItems)
  }

  async getBoardItem(id: string): Promise<BoardItem | null> {
    this.assertInitialized()
    const result = await this.pool.query<BoardItemRow>(`SELECT ${this.boardColumns()} FROM board_items WHERE id = $1`, [id])
    const row = result.rows[0]
    return row ? boardItemFromRow(decodeBoardRow(row)) : null
  }

  async applyBoardPo(input: BoardPoWrite): Promise<BoardItem> {
    this.assertInitialized()
    assertPoWrite(input)
    return transaction(this.pool, async (client) => {
      const locked = await client.query<BoardItemRow>(
        `SELECT ${this.boardColumns()} FROM board_items WHERE id = $1 FOR UPDATE`,
        [input.id]
      )
      const current = locked.rows[0]
      if (!current) throw new StorageError('INVALID_PERSISTED_DATA', `Cartão inexistente: ${input.id}`)
      if (input.onlyIf) {
        const item = boardItemFromRow(decodeBoardRow(current))
        if (!input.onlyIf(item)) return item
      }
      const nextPoTitle = input.poTitle === undefined ? current.po_title : nullableText(input.poTitle)
      const nextPoStatus = input.poStatus === undefined ? current.po_status : input.poStatus
      const nextPoReason = input.poReason === undefined ? current.po_reason : nullableText(input.poReason)
      const params: unknown[] = [
        input.id,
        nextPoTitle,
        input.poNote === undefined ? current.po_note : nullableText(input.poNote),
        nextPoStatus,
        nextPoReason
      ]
      // A ação do usuário (e o controle dela) só grava com a coluna presente; a
      // regra é a do SQLite. O controle é ASCII do contrato: vai sem escape.
      const sets: string[] = []
      if (this.boardUserAction) {
        const userAction = nextBoardUserAction(input, decodeNullable(current.po_user_action ?? null))
        params.push(userAction === null ? null : encodePostgresText(userAction))
        sets.push(`, po_user_action = $${params.length}`)
        if (this.boardReplyKind) {
          params.push(nextBoardReplyKind(input, current.po_reply_kind ?? null, userAction))
          sets.push(`, po_reply_kind = $${params.length}`)
        }
      }
      await client.query(
        `UPDATE board_items SET
           po_title = $2, po_note = $3, po_status = $4, po_reason = $5${sets.join('')},
           po_at = clock_timestamp(), revision = revision + 1, updated_at = clock_timestamp()
         WHERE id = $1`,
        params
      )
      // Uma escrita do PO conta UM fato: status ganha prioridade sobre
      // título/observação porque é o que a reabertura e a auditoria mais
      // precisam enxergar na linha do tempo. `note` aqui é sempre o valor
      // PLANO (não escapado) — `logBoardEvent` faz o próprio encode, e passar
      // o já-escapado dobraria o escape na leitura.
      // A regra de qual fato registrar é a MESMA do SQLite (`planPoWriteEvent`).
      // As comparações usam o valor escapado dos dois lados; o que vai para a
      // nota é o plano.
      const priorEffective = (current.po_status ?? current.source_status) as BoardItemStatus
      const event = planPoWriteEvent(input, {
        priorStatus: priorEffective,
        nextStatus: nextPoStatus as BoardItemStatus | null,
        effectiveStatus: (nextPoStatus ?? current.source_status) as BoardItemStatus,
        titleChanged: nextPoTitle !== current.po_title,
        noteChanged: input.poNote !== undefined && nullableText(input.poNote) !== current.po_note,
        reasonChanged: nextPoReason !== current.po_reason,
        nextTitle: input.poTitle === undefined ? decodeNullable(current.po_title) : input.poTitle,
        nextNote: input.poNote === undefined ? decodeNullable(current.po_note) : input.poNote,
        nextReason: input.poReason === undefined ? decodeNullable(current.po_reason) : input.poReason
      })
      if (event) await this.logBoardEvent(client, { boardItemId: input.id, actor: input.actor ?? 'po', ...event })
      return this.requireBoardItem(client, input.id)
    })
  }

  async createBoardPoItem(input: BoardPoCreate): Promise<BoardItem> {
    this.assertInitialized()
    assertPoCreate(input)
    const id = `bi-po-${randomUUID().slice(0, 12)}`
    return transaction(this.pool, async (client) => {
      await client.query(
        `INSERT INTO board_items(id, project_id, project_cwd, conversation_id, origin, source_id,
           source_title, source_status, seq, po_reason, po_at, po_note)
         VALUES($1, $2, $3, $4, 'po', NULL, $5, $6,
           (SELECT COALESCE(MAX(seq), -1) + 1 FROM board_items WHERE conversation_id = $4),
           $7, clock_timestamp(), $8)`,
        [
          id,
          input.projectId,
          input.projectCwd,
          input.conversationId,
          encodePostgresText(input.title),
          input.status,
          encodePostgresText(input.reason),
          input.note?.trim() ? encodePostgresText(input.note.trim()) : null
        ]
      )
      // As aditivas só gravam com a coluna presente; sem ela, o cartão nasce sem
      // pai (ou sem ação). Um UPDATE só, para um registro só no change feed.
      const extra: string[] = []
      const values: unknown[] = [id]
      const parentId = input.parentId?.trim()
      if (parentId && this.boardParent) {
        values.push(parentId)
        extra.push(`parent_id = $${values.length}`)
      }
      const userAction = boardUserActionText(input.userAction)
      if (userAction && this.boardUserAction) {
        values.push(encodePostgresText(userAction))
        extra.push(`po_user_action = $${values.length}`)
        const replyKind = boardReplyKindValue(input.replyKind)
        if (replyKind && this.boardReplyKind) {
          values.push(replyKind)
          extra.push(`po_reply_kind = $${values.length}`)
        }
      }
      if (extra.length > 0) await client.query(`UPDATE board_items SET ${extra.join(', ')} WHERE id = $1`, values)
      await this.logBoardEvent(client, { boardItemId: id, kind: 'created', actor: 'po', toStatus: input.status, note: input.reason })
      return this.requireBoardItem(client, id)
    })
  }

  /** Cartão de pedido. Sem as colunas (banco antigo), grava o cartão sem checklist. */
  async upsertBoardPedido(input: BoardPedidoInput): Promise<BoardItem> {
    this.assertInitialized()
    const status = statusDoChecklist(input.checklist)
    const checklist = this.boardPedido ? JSON.stringify(input.checklist) : null
    return transaction(this.pool, async (client) => {
      if (input.cardId) {
        const atual = await this.requireBoardItem(client, input.cardId)
        await client.query(
          `UPDATE board_items SET source_status = $2, revision = revision + 1, updated_at = clock_timestamp()
           ${checklist === null ? '' : ', checklist = $3'}
           ${atual.sourceStatus === status ? '' : `, po_status = NULL, po_reason = NULL${this.boardUserAction ? ', po_user_action = NULL' : ''}${this.boardReplyKind ? ', po_reply_kind = NULL' : ''}`}
           WHERE id = $1`,
          checklist === null ? [input.cardId, status] : [input.cardId, status, checklist]
        )
        if (atual.sourceStatus !== status) {
          await this.logBoardEvent(client, { boardItemId: input.cardId, kind: 'status_changed', actor: 'agent', fromStatus: atual.sourceStatus, toStatus: status })
        }
        return this.requireBoardItem(client, input.cardId)
      }
      const { id, sourceId } = novoPedidoIds()
      await client.query(
        `INSERT INTO board_items(id, project_id, project_cwd, conversation_id, origin, source_id, source_title, source_status, seq)
         VALUES($1, $2, $3, $4, 'agent', $5, $6, $7,
           (SELECT COALESCE(MAX(seq), -1) + 1 FROM board_items WHERE conversation_id = $4))`,
        [id, input.projectId, input.projectCwd, input.conversationId, sourceId, encodePostgresText(input.titulo), status]
      )
      if (checklist !== null) await client.query('UPDATE board_items SET checklist = $2 WHERE id = $1', [id, checklist])
      await this.logBoardEvent(client, { boardItemId: id, kind: 'created', actor: 'agent', toStatus: status })
      return this.requireBoardItem(client, id)
    })
  }

  async addBoardUso(id: string, uso: BoardUso): Promise<void> {
    this.assertInitialized()
    if (!this.boardPedido) return
    await transaction(this.pool, async (client) => {
      const atual = await this.requireBoardItem(client, id)
      await client.query(
        'UPDATE board_items SET usou = $2, revision = revision + 1, updated_at = clock_timestamp() WHERE id = $1',
        [id, JSON.stringify(unirUso(atual.usou, uso))]
      )
    })
  }

  async dismissBoardItem(id: string, dismissed: boolean, by?: BoardDismissBy): Promise<BoardItem> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const updated = await client.query(
        `UPDATE board_items
         SET dismissed_at = ${dismissed ? 'clock_timestamp()' : 'NULL'},
             revision = revision + 1, updated_at = clock_timestamp()
         WHERE id = $1`,
        [id]
      )
      if (!updated.rowCount) throw new StorageError('INVALID_PERSISTED_DATA', `Cartão inexistente: ${id}`)
      await this.logBoardEvent(client, {
        boardItemId: id,
        kind: dismissed ? 'dismissed' : 'restored',
        actor: by?.actor ?? 'system',
        note: by?.note ?? null
      })
      return this.requireBoardItem(client, id)
    })
  }

  /**
   * Apaga as dispensas automáticas REPETIDAS EM SEQUÊNCIA no mesmo cartão e devolve quantas saíram.
   * 30/11: a faxina em paralelo (corrigida na 0.1.203) gravou ~1.780 "concluído há mais de 5 dias"
   * por cartão — 100 mil linhas na história. Fica a primeira; uma dispensa depois de uma restauração
   * (outro evento entre as duas) é legítima e fica. Manutenção, não migração: o banco da nuvem é
   * compartilhado e uma versão de schema nova trancaria o app antigo do outro PC.
   */
  async pruneRepeatedDismissals(note: string): Promise<number> {
    this.assertInitialized()
    const result = await this.pool.query(
      `DELETE FROM board_item_events WHERE id IN (
         SELECT id FROM (
           SELECT id, kind, actor, note,
                  lag(kind) OVER w AS prev_kind, lag(actor) OVER w AS prev_actor, lag(note) OVER w AS prev_note
           FROM board_item_events
           WHERE board_item_id IN (
             SELECT board_item_id FROM board_item_events
             WHERE kind = 'dismissed' AND actor = 'system' AND note = $1
             GROUP BY board_item_id HAVING count(*) > 1)
           WINDOW w AS (PARTITION BY board_item_id ORDER BY ordinal)
         ) x
         WHERE kind = 'dismissed' AND actor = 'system' AND note = $1
           AND prev_kind = 'dismissed' AND prev_actor = 'system' AND prev_note = $1)`,
      [encodePostgresText(note)]
    )
    return result.rowCount ?? 0
  }

  async listBoardItemEvents(boardItemId: string): Promise<BoardItemEvent[]> {
    this.assertInitialized()
    const result = await this.pool.query<BoardItemEventRow>(
      `SELECT ${BOARD_EVENT_COLUMNS} FROM board_item_events WHERE board_item_id = $1 ORDER BY at ASC`,
      [boardItemId]
    )
    return result.rows.map((row) =>
      boardItemEventFromRow({
        ...row,
        at: iso(row.at as unknown as Date | string),
        note: row.note === null ? null : decodePostgresText(row.note)
      })
    )
  }

  /** Escreve UMA linha da história do cartão, na MESMA transação da escrita
   *  que a motivou. */
  private async logBoardEvent(
    client: PoolClient,
    input: {
      boardItemId: string
      kind: BoardItemEvent['kind']
      actor: BoardItemEvent['actor']
      fromStatus?: BoardItemStatus | null
      toStatus?: BoardItemStatus | null
      note?: string | null
    }
  ): Promise<void> {
    const event = newBoardItemEvent({ ...input, at: '' })
    await client.query(
      `INSERT INTO board_item_events(id, board_item_id, kind, actor, from_status, to_status, note)
       VALUES($1, $2, $3, $4, $5, $6, $7)`,
      [
        event.id,
        event.boardItemId,
        event.kind,
        event.actor,
        event.fromStatus,
        event.toStatus,
        event.note === null ? null : encodePostgresText(event.note)
      ]
    )
  }

  private async requireBoardItem(client: PoolClient, id: string): Promise<BoardItem> {
    const result = await client.query<BoardItemRow>(`SELECT ${this.boardColumns()} FROM board_items WHERE id = $1`, [id])
    const row = result.rows[0]
    if (!row) throw new StorageError('INVALID_PERSISTED_DATA', `Cartão inexistente: ${id}`)
    return boardItemFromRow(decodeBoardRow(row))
  }

  async claimTask(agentId: string, filter: TaskClaimFilter = {}): Promise<TaskClaim | null> {
    this.assertInitialized()
    if (!agentId.trim()) throw new TypeError('agentId é obrigatório para reivindicar uma tarefa.')
    if (filter.projectCwds !== undefined && filter.projectCwds.length === 0) return null
    return transaction(this.pool, async (client) => {
      // SKIP LOCKED: two installations claiming at once each get a different task.
      const candidate = await client.query<{ id: string; fencing_epoch: string | number }>(
        `SELECT id, fencing_epoch FROM tasks
         WHERE status = 'pending' AND attempts < max_attempts
           AND (lease_expires_at IS NULL OR lease_expires_at <= clock_timestamp())
           AND ($1::text IS NULL OR project_cwd = $1)
           AND ($3::text[] IS NULL OR project_cwd = ANY($3::text[]))
           AND ($2::text IS NULL OR id = $2)
         ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [
          // A lista, quando presente, é o filtro; o caminho único sai de cena.
          filter.projectCwds === undefined ? filter.projectCwd ?? null : null,
          filter.taskId ?? null,
          filter.projectCwds ?? null
        ]
      )
      const row = candidate.rows[0]
      if (!row) return null
      const token = randomUUID()
      const fencingEpoch = Number(row.fencing_epoch) + 1
      const updated = await client.query<{ lease_expires_at: Date | string }>(
        `UPDATE tasks SET lease_token = $2, lease_expires_at = clock_timestamp() + ($3::int * interval '1 millisecond'),
           fencing_epoch = $4, owner_agent = $5, attempts = attempts + 1, revision = revision + 1,
           updated_at = clock_timestamp(), updated_by = $6
         WHERE id = $1 RETURNING lease_expires_at`,
        [row.id, token, TASK_LEASE_TTL_MS, fencingEpoch, agentId, this.installationId]
      )
      await this.insertTaskEvent(client, row.id, null, 'claimed', { agent: agentId, fencingEpoch })
      return {
        task: await this.requireTask(client, row.id),
        token,
        fencingEpoch,
        expiresAt: iso(updated.rows[0].lease_expires_at)
      }
    })
  }

  async renewTaskLease(taskId: string, fence: LeaseFence): Promise<TaskClaim> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const locked = await this.lockTask(client, taskId)
      assertTaskFence(taskFromRow(locked), fence, locked.lease_live === true)
      const updated = await client.query<{ lease_expires_at: Date | string }>(
        `UPDATE tasks SET lease_expires_at = clock_timestamp() + ($2::int * interval '1 millisecond'),
           updated_at = clock_timestamp()
         WHERE id = $1 RETURNING lease_expires_at`,
        [taskId, TASK_LEASE_TTL_MS]
      )
      return {
        task: await this.requireTask(client, taskId),
        token: fence.token,
        fencingEpoch: fence.fencingEpoch,
        expiresAt: iso(updated.rows[0].lease_expires_at)
      }
    })
  }

  async transitionTask(input: TaskTransition): Promise<Task> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const locked = await this.lockTask(client, input.taskId)
      const current = taskFromRow(locked)
      assertTaskFence(current, input.fence, locked.lease_live === true)
      assertTaskTransition(current, input.from, input.to)
      const ownerAgent = input.to === 'pending' ? null : input.agent ?? current.ownerAgent
      await client.query(
        `UPDATE tasks SET status = $2, owner_agent = $3, revision = revision + 1, updated_at = clock_timestamp(),
           updated_by = $5,
           lease_expires_at = CASE WHEN $4::boolean THEN clock_timestamp() ELSE lease_expires_at END
         WHERE id = $1`,
        [input.taskId, input.to, ownerAgent, LEASE_RELEASING_STATUSES.has(input.to), this.installationId]
      )
      await this.insertTaskEvent(client, input.taskId, null, 'transition', {
        from: input.from,
        to: input.to,
        ...(input.agent ? { agent: input.agent } : {}),
        ...(input.reason ? { reason: input.reason } : {})
      })
      return this.requireTask(client, input.taskId)
    })
  }

  async appendTaskStep(input: TaskStepAppend): Promise<TaskStep> {
    this.assertInitialized()
    assertStepKind(input.kind)
    return transaction(this.pool, async (client) => {
      const locked = await this.lockTask(client, input.taskId)
      assertTaskFence(taskFromRow(locked), input.fence, locked.lease_live === true)
      const id = randomUUID()
      const inserted = await client.query<{ seq: string | number }>(
        `INSERT INTO task_steps(id, task_id, seq, kind, status, agent, sdk_session_id)
         SELECT $1::text, $2::text, COALESCE(MAX(seq), 0) + 1, $3::text, 'running', $4::text, $5::text
         FROM task_steps WHERE task_id = $2::text
         RETURNING seq`,
        [id, input.taskId, input.kind, input.agent ?? null, input.sdkSessionId ?? null]
      )
      await this.insertTaskEvent(client, input.taskId, id, 'step_started', {
        kind: input.kind,
        seq: Number(inserted.rows[0].seq),
        ...(input.agent ? { agent: input.agent } : {})
      })
      return this.requireStep(client, id)
    })
  }

  async finishTaskStep(input: TaskStepFinish): Promise<TaskStep> {
    this.assertInitialized()
    assertStepFinalStatus(input.status)
    return transaction(this.pool, async (client) => {
      const stepRow = await client.query<TaskStepRow>(
        `SELECT ${STEP_COLUMNS} FROM task_steps WHERE id = $1 FOR UPDATE`,
        [input.stepId]
      )
      const step = stepRow.rows[0]
      if (!step) throw new StorageError('INVALID_PERSISTED_DATA', `Etapa ${input.stepId} não existe.`)
      const locked = await this.lockTask(client, step.task_id)
      assertTaskFence(taskFromRow(locked), input.fence, locked.lease_live === true)
      if (step.finished_at) {
        throw new StorageError('TASK_INVALID_TRANSITION', `Etapa ${input.stepId} já foi finalizada.`)
      }
      await client.query(
        `UPDATE task_steps SET status = $2, finished_at = clock_timestamp(), error_json = $3,
           revision = revision + 1, updated_at = clock_timestamp()
         WHERE id = $1`,
        [input.stepId, input.status, input.error ? encodePostgresJsonParam(normalizeJson(input.error)) : null]
      )
      await this.insertTaskEvent(client, step.task_id, input.stepId, 'step_finished', {
        kind: step.kind,
        seq: Number(step.seq),
        status: input.status,
        ...(input.error ? { error: input.error } : {})
      })
      return this.requireStep(client, input.stepId)
    })
  }

  async addTaskDeliverable(input: TaskDeliverableAdd): Promise<TaskDeliverable> {
    this.assertInitialized()
    assertDeliverableKind(input.kind)
    if (!input.summary.trim()) throw new StorageError('INVALID_PERSISTED_DATA', 'Entrega precisa de resumo.')
    return transaction(this.pool, async (client) => {
      const locked = await this.lockTask(client, input.taskId)
      assertTaskFence(taskFromRow(locked), input.fence, locked.lease_live === true)
      if (input.stepId) {
        const step = await client.query('SELECT 1 FROM task_steps WHERE id = $1 AND task_id = $2', [
          input.stepId,
          input.taskId
        ])
        if (!step.rowCount) {
          throw new StorageError('INVALID_PERSISTED_DATA', `Etapa ${input.stepId} não pertence à tarefa ${input.taskId}.`)
        }
      }
      const id = randomUUID()
      await client.query(
        `INSERT INTO task_deliverables(id, task_id, step_id, kind, summary, payload_path, payload_hash, verified, verified_by)
         VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          id,
          input.taskId,
          input.stepId ?? null,
          input.kind,
          encodePostgresText(input.summary),
          input.payloadPath ?? null,
          input.payloadHash ?? null,
          input.verified === true,
          input.verifiedBy ?? null
        ]
      )
      await this.insertTaskEvent(client, input.taskId, input.stepId ?? null, 'deliverable_added', {
        deliverableId: id,
        kind: input.kind,
        summary: input.summary
      })
      const result = await client.query<TaskDeliverableRow>(
        `SELECT ${DELIVERABLE_COLUMNS} FROM task_deliverables WHERE id = $1`,
        [id]
      )
      return taskDeliverableFromRow(decodeDeliverableRow(result.rows[0]))
    })
  }

  async appendTaskEvent(input: TaskEventAppend): Promise<TaskEvent> {
    this.assertInitialized()
    if (!input.kind.trim()) throw new StorageError('INVALID_PERSISTED_DATA', 'Evento precisa de tipo.')
    return transaction(this.pool, async (client) => {
      await this.lockTask(client, input.taskId)
      if (input.stepId != null) {
        const step = await client.query('SELECT 1 FROM task_steps WHERE id = $1 AND task_id = $2', [
          input.stepId,
          input.taskId
        ])
        if (!step.rowCount) {
          throw new StorageError('INVALID_PERSISTED_DATA', `Etapa ${input.stepId} não pertence à tarefa ${input.taskId}.`)
        }
      }
      return this.insertTaskEvent(client, input.taskId, input.stepId ?? null, input.kind, input.data ?? {})
    })
  }

  async insertLlmCall(input: LlmCallInsert): Promise<LlmCall> {
    this.assertInitialized()
    const id = input.id ?? randomUUID()
    const day = new Date().toISOString().slice(0, 10)
    const subagentType = input.subagentType ?? null
    const subagentKey = subagentType ?? ''
    const cacheReadTokens = input.cacheReadTokens ?? 0
    const cacheWriteTokens = input.cacheWriteTokens ?? 0
    const costUsd = input.costUsd ?? null
    return transaction(this.pool, async (client) => {
      await client.query(
        `INSERT INTO llm_calls(
           id, conv_id, turn_id, node_id, parent_node_id, subagent_type, task_description,
           seq, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
           cost_usd, input_preview, output_preview
         ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          id,
          input.convId,
          input.turnId,
          input.nodeId,
          input.parentNodeId ?? null,
          subagentType,
          input.taskDescription ? encodePostgresText(input.taskDescription) : null,
          input.seq,
          input.model,
          input.inputTokens,
          input.outputTokens,
          cacheReadTokens,
          cacheWriteTokens,
          costUsd,
          input.inputPreview ? encodePostgresText(input.inputPreview) : null,
          input.outputPreview ? encodePostgresText(input.outputPreview) : null
        ]
      )
      // Agregado incremental na MESMA transação: o total da conversa continua
      // correto mesmo que a poda de 15 dias já tenha apagado o detalhe.
      await client.query(
        `INSERT INTO llm_usage_totals(
           conv_id, day, model, subagent_type, sum_input, sum_output, sum_cache_read, sum_cache_write, sum_cost, call_count
         ) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)
         ON CONFLICT(conv_id, day, model, subagent_type) DO UPDATE SET
           sum_input = llm_usage_totals.sum_input + EXCLUDED.sum_input,
           sum_output = llm_usage_totals.sum_output + EXCLUDED.sum_output,
           sum_cache_read = llm_usage_totals.sum_cache_read + EXCLUDED.sum_cache_read,
           sum_cache_write = llm_usage_totals.sum_cache_write + EXCLUDED.sum_cache_write,
           sum_cost = CASE
             WHEN EXCLUDED.sum_cost IS NULL THEN llm_usage_totals.sum_cost
             ELSE COALESCE(llm_usage_totals.sum_cost, 0) + EXCLUDED.sum_cost
           END,
           call_count = llm_usage_totals.call_count + EXCLUDED.call_count`,
        [input.convId, day, input.model, subagentKey, input.inputTokens, input.outputTokens, cacheReadTokens, cacheWriteTokens, costUsd]
      )
      const result = await client.query<LlmCallRow>(`SELECT ${LLM_CALL_COLUMNS} FROM llm_calls WHERE id = $1`, [id])
      return llmCallFromRow(decodeLlmCallRow(result.rows[0]))
    })
  }

  async updateLlmCall(id: string, usage: LlmCallUsageUpdate): Promise<LlmCall | null> {
    this.assertInitialized()
    const cacheReadTokens = usage.cacheReadTokens ?? 0
    const cacheWriteTokens = usage.cacheWriteTokens ?? 0
    return transaction(this.pool, async (client) => {
      const oldResult = await client.query<LlmCallRow>(`SELECT ${LLM_CALL_COLUMNS} FROM llm_calls WHERE id = $1 FOR UPDATE`, [id])
      const old = oldResult.rows[0]
      if (!old) return null
      const oldCost = old.cost_usd == null ? null : Number(old.cost_usd)
      const newCost = usage.costUsd === undefined ? oldCost : usage.costUsd
      await client.query(`UPDATE llm_calls SET input_tokens = $1, output_tokens = $2, cache_read_tokens = $3, cache_write_tokens = $4, cost_usd = $5 WHERE id = $6`, [usage.inputTokens, usage.outputTokens, cacheReadTokens, cacheWriteTokens, newCost, id])
      const deltaCost = oldCost == null || newCost == null ? null : newCost - oldCost
      await client.query(`UPDATE llm_usage_totals SET sum_input = sum_input + $1, sum_output = sum_output + $2, sum_cache_read = sum_cache_read + $3, sum_cache_write = sum_cache_write + $4, sum_cost = CASE WHEN $5::double precision IS NULL THEN sum_cost ELSE COALESCE(sum_cost, 0) + $5 END WHERE conv_id = $6 AND day = substring($7, 1, 10) AND model = $8 AND subagent_type = $9`, [usage.inputTokens - Number(old.input_tokens), usage.outputTokens - Number(old.output_tokens), cacheReadTokens - Number(old.cache_read_tokens), cacheWriteTokens - Number(old.cache_write_tokens), deltaCost, old.conv_id, old.created_at, old.model, old.subagent_type ?? ''])
      const result = await client.query<LlmCallRow>(`SELECT ${LLM_CALL_COLUMNS} FROM llm_calls WHERE id = $1`, [id])
      return llmCallFromRow(decodeLlmCallRow(result.rows[0]))
    })
  }

  async listLlmCalls(convId: string): Promise<LlmCall[]> {
    this.assertInitialized()
    const result = await this.pool.query<LlmCallRow>(
      `SELECT ${LLM_CALL_COLUMNS} FROM llm_calls WHERE conv_id = $1 ORDER BY created_at ASC, seq ASC`,
      [convId]
    )
    return result.rows.map((row) => llmCallFromRow(decodeLlmCallRow(row)))
  }

  async listLlmUsageTotals(convId: string): Promise<LlmUsageTotal[]> {
    this.assertInitialized()
    const result = await this.pool.query<LlmUsageTotalRow>(
      `SELECT conv_id, day, model, subagent_type, sum_input, sum_output, sum_cache_read, sum_cache_write, sum_cost, call_count
       FROM llm_usage_totals WHERE conv_id = $1 ORDER BY day ASC, model ASC, subagent_type ASC`,
      [convId]
    )
    return result.rows.map(llmUsageTotalFromRow)
  }

  /** O lote da fila de telemetria: uma transação (postgresTelemetryBatch.ts). */
  async writeTelemetryBatch(batch: TelemetryBatch): Promise<void> {
    this.assertInitialized()
    await writePostgresTelemetryBatch(this.pool, batch)
  }

  async insertTurnTime(input: TurnTimeInsert): Promise<void> {
    this.assertInitialized()
    await this.pool.query(
      `INSERT INTO conversation_turn_time(id, conv_id, turn_id, duration_ms, created_at) VALUES($1, $2, $3, $4, $5)`,
      [randomUUID(), input.convId, input.turnId, Math.max(0, Math.round(input.durationMs)), new Date().toISOString()]
    )
  }

  async turnTimeTotals(convId: string): Promise<TurnTimeTotals> {
    this.assertInitialized()
    const sum = await this.pool.query<{ total: string | number; turns: string | number }>(
      `SELECT COALESCE(SUM(duration_ms), 0) AS total, COUNT(*) AS turns FROM conversation_turn_time WHERE conv_id = $1`,
      [convId]
    )
    const last = await this.pool.query<{ duration_ms: string | number }>(
      `SELECT duration_ms FROM conversation_turn_time WHERE conv_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [convId]
    )
    return {
      totalMs: Number(sum.rows[0]?.total ?? 0),
      turns: Number(sum.rows[0]?.turns ?? 0),
      lastMs: last.rows[0] ? Number(last.rows[0].duration_ms) : null
    }
  }

  // Histórico do contexto: SQL em postgresContextHistory.ts.
  async saveContextTurn(write: ContextTurnWrite): Promise<void> {
    this.assertInitialized()
    await savePostgresContextTurn(this.pool, write)
  }

  async listContextTurns(convId: string, limit: number): Promise<ContextTurnSummary[]> {
    this.assertInitialized()
    return listPostgresContextTurns(this.pool, convId, limit)
  }

  async readContextTurn(convId: string, turnId: string): Promise<ContextTurnDetail | null> {
    this.assertInitialized()
    return readPostgresContextTurn(this.pool, convId, turnId)
  }

  async deleteContextTurns(convId: string): Promise<number> {
    this.assertInitialized()
    return deletePostgresContextTurns(this.pool, convId)
  }

  async pruneOrphanContextBlobs(): Promise<number> {
    this.assertInitialized()
    return prunePostgresOrphanContextBlobs(this.pool)
  }

  // Prints dos cartões: SQL em postgresBoardPrints.ts (tabela garantida na abertura).
  async addBoardItemPrint(print: BoardItemPrintWrite, keep: number): Promise<void> {
    this.assertInitialized()
    if (!this.boardPrints) throw new StorageError('STORAGE_OFFLINE', 'Os prints dos cartões não estão disponíveis neste PostgreSQL.', false)
    await addPostgresBoardItemPrint(this.pool, print, keep)
  }

  async listBoardItemPrints(query: BoardItemPrintQuery): Promise<BoardItemPrintRecord[]> {
    this.assertInitialized()
    return this.boardPrints ? listPostgresBoardItemPrints(this.pool, query) : []
  }

  async getBoardItemPrint(id: string): Promise<(BoardItemPrintRecord & { data: Uint8Array }) | null> {
    this.assertInitialized()
    return this.boardPrints ? getPostgresBoardItemPrint(this.pool, id) : null
  }

  async pruneBoardItemPrints(cutoffIso: string): Promise<number> {
    this.assertInitialized()
    return this.boardPrints ? prunePostgresBoardItemPrints(this.pool, cutoffIso) : 0
  }

  // Tarefas agendadas: SQL em postgresTarefas.ts (tabelas garantidas na abertura).
  private tarefasProntas(): void {
    this.assertInitialized()
    if (!this.tarefas) throw new StorageError('STORAGE_OFFLINE', 'As tarefas agendadas não estão disponíveis neste PostgreSQL.', false)
  }

  async listTarefas(): Promise<TarefaRegistro[]> {
    this.assertInitialized()
    return this.tarefas ? pgTarefas.listPostgresTarefas(this.pool) : []
  }

  async listTarefaRodadas(tarefaIds: string[], porTarefa: number): Promise<TarefaRodada[]> {
    this.assertInitialized()
    return this.tarefas ? pgTarefas.listPostgresTarefaRodadas(this.pool, tarefaIds, porTarefa) : []
  }

  async insertTarefa(tarefa: Tarefa): Promise<void> {
    this.tarefasProntas()
    await pgTarefas.insertPostgresTarefa(this.pool, tarefa)
  }

  async updateTarefaEstado(patch: TarefaEstadoPatch): Promise<boolean> {
    this.tarefasProntas()
    return pgTarefas.updatePostgresTarefaEstado(this.pool, patch)
  }

  async marcarTarefaVista(id: string, atualizadaEm: string): Promise<void> {
    this.tarefasProntas()
    await pgTarefas.marcarPostgresTarefaVista(this.pool, id, atualizadaEm)
  }

  async cancelTarefasDaConversa(convId: string, atualizadaEm: string): Promise<number> {
    this.assertInitialized()
    return this.tarefas ? pgTarefas.cancelPostgresTarefasDaConversa(this.pool, convId, atualizadaEm) : 0
  }

  async claimTarefa(claim: TarefaClaim): Promise<boolean> {
    this.assertInitialized()
    return this.tarefas ? pgTarefas.claimPostgresTarefa(this.pool, claim) : false
  }

  async renewTarefaLease(id: string, token: string, ate: number): Promise<boolean> {
    this.assertInitialized()
    return this.tarefas ? pgTarefas.renewPostgresTarefaLease(this.pool, id, token, ate) : false
  }

  async releaseTarefaLease(id: string, token: string): Promise<void> {
    this.assertInitialized()
    if (this.tarefas) await pgTarefas.releasePostgresTarefaLease(this.pool, id, token)
  }

  async finishTarefaRodada(fim: TarefaFimRodada): Promise<boolean> {
    this.tarefasProntas()
    return pgTarefas.finishPostgresTarefaRodada(this.pool, fim)
  }

  // Registro dos envios de handoff: SQL em postgresHandoff.ts.
  async createHandoffEnvios(input: HandoffEnvioCreate[]): Promise<HandoffEnvio[]> {
    this.assertInitialized()
    return createPostgresHandoffEnvios(this.pool, input)
  }

  async listHandoffEnvios(query: HandoffEnvioQuery): Promise<HandoffEnvio[]> {
    this.assertInitialized()
    return listPostgresHandoffEnvios(this.pool, query)
  }

  async updateHandoffEnvio(id: string, patch: HandoffEnvioPatch): Promise<HandoffEnvio> {
    this.assertInitialized()
    return updatePostgresHandoffEnvio(this.pool, id, patch)
  }

  async updateHandoffEntrega(id: string, patch: HandoffEntregaPatch): Promise<HandoffEnvio> {
    this.assertInitialized()
    return updatePostgresHandoffEntrega(this.pool, id, patch)
  }

  async addHandoffTime(input: HandoffTimeAdd): Promise<void> {
    this.assertInitialized()
    const time = normalizeHandoffTimeAdd(input)
    if (time) await addPostgresHandoffTime(this.pool, time)
  }

  async getTask(taskId: string): Promise<Task | null> {
    this.assertInitialized()
    const result = await this.pool.query<TaskRow>(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1`, [taskId])
    return result.rows[0] ? taskFromRow(decodeTaskRow(result.rows[0])) : null
  }

  async listTasks(query?: TaskQuery): Promise<Task[]> {
    this.assertInitialized()
    if (query?.ids && query.ids.length === 0) return []
    const clauses: string[] = []
    const params: unknown[] = []
    if (query?.status !== undefined) {
      const statuses = Array.isArray(query.status) ? query.status : [query.status]
      if (statuses.length === 0) return []
      params.push(statuses)
      clauses.push(`status = ANY($${params.length}::text[])`)
    }
    // Caminhos equivalentes vencem o caminho único: é o mesmo projeto visto de
    // PCs diferentes, e é aqui que essa distinção de fato aparece.
    if (query?.projectCwds !== undefined) {
      if (query.projectCwds.length === 0) return []
      params.push(query.projectCwds)
      clauses.push(`project_cwd = ANY($${params.length}::text[])`)
    } else if (query?.projectCwd !== undefined) {
      params.push(query.projectCwd)
      clauses.push(`project_cwd = $${params.length}`)
    }
    if (query?.conversationId !== undefined) {
      params.push(query.conversationId)
      clauses.push(`conversation_id = $${params.length}`)
    }
    if (query?.parentTaskId !== undefined) {
      if (query.parentTaskId === null) clauses.push('parent_task_id IS NULL')
      else {
        params.push(query.parentTaskId)
        clauses.push(`parent_task_id = $${params.length}`)
      }
    }
    if (query?.ids) {
      params.push(query.ids)
      clauses.push(`id = ANY($${params.length}::text[])`)
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    let limit = ''
    if (query?.limit !== undefined) {
      params.push(Math.max(1, Math.floor(query.limit)))
      limit = ` LIMIT $${params.length}`
    }
    const result = await this.pool.query<TaskRow>(
      `SELECT ${TASK_COLUMNS} FROM tasks ${where} ORDER BY created_at, id${limit}`,
      params
    )
    return result.rows.map((row) => taskFromRow(decodeTaskRow(row)))
  }

  async listTaskSteps(taskId: string): Promise<TaskStep[]> {
    this.assertInitialized()
    const result = await this.pool.query<TaskStepRow>(
      `SELECT ${STEP_COLUMNS} FROM task_steps WHERE task_id = $1 ORDER BY seq`,
      [taskId]
    )
    return result.rows.map((row) => taskStepFromRow(decodeStepRow(row)))
  }

  async listTaskDeliverables(taskId: string): Promise<TaskDeliverable[]> {
    this.assertInitialized()
    const result = await this.pool.query<TaskDeliverableRow>(
      `SELECT ${DELIVERABLE_COLUMNS} FROM task_deliverables WHERE task_id = $1 ORDER BY created_at, id`,
      [taskId]
    )
    return result.rows.map((row) => taskDeliverableFromRow(decodeDeliverableRow(row)))
  }

  async listTaskEvents(taskId: string): Promise<TaskEvent[]> {
    this.assertInitialized()
    const result = await this.pool.query<TaskEventRow>(
      `SELECT ${EVENT_COLUMNS} FROM task_events WHERE task_id = $1 ORDER BY ordinal`,
      [taskId]
    )
    return result.rows.map((row) => taskEventFromRow(decodeEventRow(row)))
  }

  /** Row lock + lease liveness evaluated on the server clock, so fence checks
   *  never depend on the client's wall time. */
  private async lockTask(client: PoolClient, taskId: string): Promise<LockedTaskRow> {
    const result = await client.query<LockedTaskRow>(
      `SELECT ${TASK_COLUMNS}, lease_expires_at > clock_timestamp() AS lease_live
       FROM tasks WHERE id = $1 FOR UPDATE`,
      [taskId]
    )
    const row = result.rows[0]
    if (!row) throw new StorageError('INVALID_PERSISTED_DATA', `Tarefa ${taskId} não existe.`)
    return { ...decodeTaskRow(row), lease_live: row.lease_live }
  }

  private async requireTask(client: PoolClient, taskId: string): Promise<Task> {
    const result = await client.query<TaskRow>(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1`, [taskId])
    if (!result.rows[0]) throw new StorageError('INVALID_PERSISTED_DATA', `Tarefa ${taskId} não existe.`)
    return taskFromRow(decodeTaskRow(result.rows[0]))
  }

  private async requireStep(client: PoolClient, stepId: string): Promise<TaskStep> {
    const result = await client.query<TaskStepRow>(`SELECT ${STEP_COLUMNS} FROM task_steps WHERE id = $1`, [stepId])
    if (!result.rows[0]) throw new StorageError('INVALID_PERSISTED_DATA', `Etapa ${stepId} não existe.`)
    return taskStepFromRow(decodeStepRow(result.rows[0]))
  }

  private async insertTaskEvent(
    client: PoolClient,
    taskId: string,
    stepId: string | null,
    kind: string,
    data: Record<string, unknown>
  ): Promise<TaskEvent> {
    const id = randomUUID()
    const result = await client.query<TaskEventRow>(
      `INSERT INTO task_events(id, task_id, step_id, kind, data_json, installation_id)
       VALUES($1, $2, $3, $4, $5, $6)
       RETURNING ${EVENT_COLUMNS}`,
      [id, taskId, stepId, kind, encodePostgresJsonParam(normalizeJson(data)), this.installationId]
    )
    return taskEventFromRow(decodeEventRow(result.rows[0]))
  }

  // -------------------------------------------------------------------------
  // Memory service. Same contract as SQLite; the trigger on memory_entries fans
  // every committed revision out to the other installations.
  // -------------------------------------------------------------------------

  async listMemoryEntries(query?: { status?: MemoryEntryStatus }): Promise<MemoryEntry[]> {
    this.assertInitialized()
    const result = query?.status
      ? await this.pool.query<MemoryEntryRow>(
          `SELECT ${MEMORY_ENTRY_COLUMNS} FROM memory_entries WHERE status = $1 ORDER BY rel_path`,
          [query.status]
        )
      : await this.pool.query<MemoryEntryRow>(`SELECT ${MEMORY_ENTRY_COLUMNS} FROM memory_entries ORDER BY rel_path`)
    return result.rows.map((row) => memoryEntryFromRow(decodeMemoryEntryRow(row)))
  }

  async getMemoryEntryByPath(relPath: string): Promise<MemoryEntry | null> {
    this.assertInitialized()
    const result = await this.pool.query<MemoryEntryRow>(
      `SELECT ${MEMORY_ENTRY_COLUMNS} FROM memory_entries WHERE rel_path = $1`,
      [relPath]
    )
    return result.rows[0] ? memoryEntryFromRow(decodeMemoryEntryRow(result.rows[0])) : null
  }

  async writeMemoryEntry(write: MemoryEntryWrite): Promise<MemoryEntry> {
    this.assertInitialized()
    return transaction(this.pool, (client) => this.writeMemoryEntryInTx(client, write))
  }

  async enqueueMemoryProposal(input: MemoryProposalCreate): Promise<MemoryProposal> {
    this.assertInitialized()
    const id = input.id?.trim() || newMemoryId()
    const result = await this.pool.query<MemoryProposalRow>(
      `INSERT INTO memory_proposals(id, op, rel_path, title, hook, body, scope, project_cwd, domain,
         origin_conversation_id, origin_message_id, origin_agent, status, proposed_by, expected_revision, updated_by)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13, $14, $15)
       RETURNING ${MEMORY_PROPOSAL_COLUMNS}`,
      [
        id,
        input.op,
        input.relPath,
        input.title == null ? null : encodePostgresText(input.title),
        input.hook == null ? null : encodePostgresText(input.hook),
        input.body == null ? null : encodePostgresText(input.body),
        input.scope,
        input.projectCwd ?? null,
        input.domain ?? null,
        input.originConversationId ?? null,
        input.originMessageId ?? null,
        input.originAgent ?? null,
        input.proposedBy,
        input.expectedRevision ?? null,
        this.installationId
      ]
    )
    return memoryProposalFromRow(decodeMemoryProposalRow(result.rows[0]))
  }

  async claimMemoryProposal(): Promise<MemoryProposalClaim | null> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const candidate = await client.query<{ id: string }>(
        `SELECT id FROM memory_proposals
         WHERE status = 'pending' AND (lease_expires_at IS NULL OR lease_expires_at <= clock_timestamp())
         ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`
      )
      const row = candidate.rows[0]
      if (!row) return null
      const token = randomUUID()
      const updated = await client.query<MemoryProposalRow>(
        `UPDATE memory_proposals SET lease_token = $2,
           lease_expires_at = clock_timestamp() + ($3::int * interval '1 millisecond'),
           attempts = attempts + 1, updated_at = clock_timestamp(), updated_by = $4
         WHERE id = $1 RETURNING ${MEMORY_PROPOSAL_COLUMNS}`,
        [row.id, token, MEMORY_PROPOSAL_LEASE_TTL_MS, this.installationId]
      )
      const proposal = memoryProposalFromRow(decodeMemoryProposalRow(updated.rows[0]))
      return { proposal, token, expiresAt: proposal.leaseExpiresAt! }
    })
  }

  async settleMemoryProposal(input: MemoryProposalSettle): Promise<MemoryProposal> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const locked = await client.query<MemoryProposalRow & { lease_live: boolean | null }>(
        `SELECT ${MEMORY_PROPOSAL_COLUMNS}, lease_expires_at > clock_timestamp() AS lease_live
         FROM memory_proposals WHERE id = $1 FOR UPDATE`,
        [input.proposalId]
      )
      const row = locked.rows[0]
      if (!row) throw new StorageError('INVALID_PERSISTED_DATA', `Proposta de memória ${input.proposalId} não existe.`)
      const current = memoryProposalFromRow(decodeMemoryProposalRow(row))
      // Liveness comes from the server clock; assertProposalLease only compares token + status.
      assertProposalLease(
        { ...current, leaseExpiresAt: row.lease_live === true ? current.leaseExpiresAt : null },
        input.token,
        Number.NEGATIVE_INFINITY
      )
      if (input.outcome === 'applied') {
        assertMemoryProposalApplication(current, input.entry)
        const entryId = (await this.writeMemoryEntryInTx(client, input.entry)).id
        await client.query(
          `UPDATE memory_proposals SET status = 'applied', entry_id = $2, reason = NULL, lease_token = NULL,
             lease_expires_at = NULL, updated_at = clock_timestamp(), updated_by = $3 WHERE id = $1`,
          [input.proposalId, entryId ?? null, this.installationId]
        )
      } else if (input.outcome === 'requeue') {
        await client.query(
          `UPDATE memory_proposals SET reason = $2, lease_token = NULL, lease_expires_at = NULL,
             updated_at = clock_timestamp(), updated_by = $3 WHERE id = $1`,
          [input.proposalId, encodePostgresText(input.reason), this.installationId]
        )
      } else {
        await client.query(
          `UPDATE memory_proposals SET status = $2, reason = $3, lease_token = NULL, lease_expires_at = NULL,
             updated_at = clock_timestamp(), updated_by = $4 WHERE id = $1`,
          [input.proposalId, input.outcome, encodePostgresText(input.reason), this.installationId]
        )
      }
      const result = await client.query<MemoryProposalRow>(
        `SELECT ${MEMORY_PROPOSAL_COLUMNS} FROM memory_proposals WHERE id = $1`,
        [input.proposalId]
      )
      return memoryProposalFromRow(decodeMemoryProposalRow(result.rows[0]))
    })
  }

  async listMemoryProposals(query?: MemoryProposalQuery): Promise<MemoryProposal[]> {
    this.assertInitialized()
    const params: unknown[] = []
    let where = ''
    if (query?.status !== undefined) {
      const statuses = Array.isArray(query.status) ? query.status : [query.status]
      if (statuses.length === 0) return []
      params.push(statuses)
      where = `WHERE status = ANY($${params.length}::text[])`
    }
    let limit = ''
    if (query?.limit !== undefined) {
      params.push(Math.max(1, Math.floor(query.limit)))
      limit = ` LIMIT $${params.length}`
    }
    const result = await this.pool.query<MemoryProposalRow>(
      `SELECT ${MEMORY_PROPOSAL_COLUMNS} FROM memory_proposals ${where} ORDER BY created_at, id${limit}`,
      params
    )
    return result.rows.map((row) => memoryProposalFromRow(decodeMemoryProposalRow(row)))
  }

  async deleteMemoryProposal(id: string): Promise<boolean> {
    this.assertInitialized()
    return transaction(this.pool, async (client) => {
      const locked = await client.query<MemoryProposalRow>(
        `SELECT ${MEMORY_PROPOSAL_COLUMNS} FROM memory_proposals WHERE id = $1 FOR UPDATE`,
        [id]
      )
      const row = locked.rows[0]
      if (!row) return false
      const status = memoryProposalFromRow(decodeMemoryProposalRow(row)).status
      if (status !== 'conflict' && status !== 'rejected') {
        throw new StorageError('INVALID_PERSISTED_DATA', `Proposta de memória ${id} está em ${status}; só propostas em conflict/rejected podem ser descartadas.`)
      }
      await client.query('DELETE FROM memory_proposals WHERE id = $1', [id])
      return true
    })
  }

  private async writeMemoryEntryInTx(client: PoolClient, write: MemoryEntryWrite): Promise<MemoryEntry> {
    const next = normalizeMemoryEntryWrite(write)
    // A row lock cannot protect an absent path. Serialize inserts and updates on
    // the same path so concurrent creates deterministically fail revision CAS.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`memory:${next.relPath}`])
    const current = await client.query<{ revision: string | number }>(
      'SELECT revision FROM memory_entries WHERE rel_path = $1 FOR UPDATE',
      [next.relPath]
    )
    this.assertRevision(next.expectedRevision, current.rows[0]?.revision, `Memória ${next.relPath}`)
    const params = [
      next.relPath,
      encodePostgresText(next.title),
      encodePostgresText(next.hook),
      next.scope,
      next.projectCwd,
      next.domain,
      encodePostgresText(next.body),
      next.bodyHash,
      next.status,
      next.originConversationId,
      next.originMessageId,
      next.originAgent,
      next.supersedesId,
      this.installationId
    ]
    const result = current.rows[0]
      ? await client.query<MemoryEntryRow>(
          `UPDATE memory_entries SET title = $2, hook = $3, scope = $4, project_cwd = $5, domain = $6, body = $7,
             body_hash = $8, revision = revision + 1, status = $9, origin_conversation_id = $10, origin_message_id = $11,
             origin_agent = $12, supersedes_id = $13, updated_at = clock_timestamp(), updated_by = $14
           WHERE rel_path = $1 RETURNING ${MEMORY_ENTRY_COLUMNS}`,
          params
        )
      : await client.query<MemoryEntryRow>(
          `INSERT INTO memory_entries(rel_path, title, hook, scope, project_cwd, domain, body, body_hash, status,
             origin_conversation_id, origin_message_id, origin_agent, supersedes_id, updated_by, id)
           VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           RETURNING ${MEMORY_ENTRY_COLUMNS}`,
          [...params, newMemoryId()]
        )
    return memoryEntryFromRow(decodeMemoryEntryRow(result.rows[0]))
  }

  async enqueueAgentInput(conversationId: string, message: import('@anthropic-ai/claude-agent-sdk').SDKUserMessage, messageUuid = randomUUID()): Promise<AgentInputQueueItem> {
    return transaction(this.pool, async (client) => {
      const existing = await client.query('SELECT * FROM agent_input_queue WHERE conversation_id=$1 AND message_uuid=$2', [conversationId, messageUuid])
      if (existing.rows[0]) return this.queueItem(existing.rows[0])
      const result = await client.query(`INSERT INTO agent_input_queue(conversation_id, sequence, message_uuid, payload_json) VALUES($1, COALESCE((SELECT MAX(sequence)+1 FROM agent_input_queue WHERE conversation_id=$1),1), $2, $3) RETURNING *`, [conversationId, messageUuid, JSON.stringify(message)])
      return this.queueItem(result.rows[0])
    })
  }
  async claimNextAgentInput(conversationId: string): Promise<AgentInputQueueItem | null> {
    return transaction(this.pool, async (client) => {
      const result = await client.query(`SELECT * FROM agent_input_queue q WHERE conversation_id=$1 AND status='pending' AND available_at <= clock_timestamp() AND NOT EXISTS (SELECT 1 FROM agent_input_queue p WHERE p.conversation_id=q.conversation_id AND p.sequence<q.sequence AND p.status='processing') ORDER BY sequence LIMIT 1 FOR UPDATE`, [conversationId])
      if (!result.rows[0]) return null
      const updated = await client.query(`UPDATE agent_input_queue SET status='processing', attempt_count=attempt_count+1, processing_started_at=clock_timestamp(), updated_at=clock_timestamp() WHERE id=$1 RETURNING *`, [result.rows[0].id])
      return this.queueItem(updated.rows[0])
    })
  }
  async completeAgentInput(id: number): Promise<void> { await this.pool.query("DELETE FROM agent_input_queue WHERE id=$1 AND status='processing'", [id]) }
  async requeueAgentInput(id: number, error?: string): Promise<void> { await this.pool.query("UPDATE agent_input_queue SET status='pending', processing_started_at=NULL, last_error=$2, updated_at=clock_timestamp() WHERE id=$1 AND status='processing'", [id, error ?? null]) }
  async recoverAgentInput(conversationId?: string): Promise<number> { const result = await this.pool.query(`UPDATE agent_input_queue SET status='pending', processing_started_at=NULL, updated_at=clock_timestamp() WHERE status='processing' ${conversationId ? 'AND conversation_id=$1' : ''}`, conversationId ? [conversationId] : []); return result.rowCount ?? 0 }
  async listAgentInputs(conversationId: string): Promise<AgentInputQueueItem[]> { const result = await this.pool.query('SELECT * FROM agent_input_queue WHERE conversation_id=$1 ORDER BY sequence', [conversationId]); return result.rows.map((row) => this.queueItem(row)) }
  private queueItem(row: Record<string, unknown>): AgentInputQueueItem { const isoValue = (value: unknown) => value instanceof Date ? value.toISOString() : String(value); return { id: Number(row.id), conversationId: String(row.conversation_id), messageUuid: String(row.message_uuid), message: (typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json) as AgentInputQueueItem['message'], sequence: Number(row.sequence), status: row.status as AgentInputQueueItem['status'], attemptCount: Number(row.attempt_count), availableAt: isoValue(row.available_at), processingStartedAt: row.processing_started_at ? isoValue(row.processing_started_at) : null, lastError: row.last_error ? String(row.last_error) : null, createdAt: isoValue(row.created_at), updatedAt: isoValue(row.updated_at) } }

  async listConversationOutbox(): Promise<ConversationOutboxItem[]> {
    const result = await this.pool.query('SELECT conversation_id, item_id, payload_json FROM conversation_outbox ORDER BY conversation_id, position')
    return result.rows.map((row) => ({
      conversationId: String(row.conversation_id),
      id: String(row.item_id),
      payload: typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json
    }))
  }

  async replaceConversationOutbox(conversationId: string, items: ReadonlyArray<{ id: string; payload: unknown }>): Promise<void> {
    await transaction(this.pool, async (client) => {
      await client.query('DELETE FROM conversation_outbox WHERE conversation_id=$1', [conversationId])
      for (const [position, item] of items.entries()) {
        await client.query(
          'INSERT INTO conversation_outbox(conversation_id, item_id, position, payload_json) VALUES($1, $2, $3, $4)',
          [conversationId, item.id, position, JSON.stringify(item.payload)]
        )
      }
    })
  }

  subscribe(handler: RepositoryChangeHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  private async assertFence(client: PoolClient, conversationId: string, fence?: ConversationWrite['lease']): Promise<void> {
    if (!fence) {
      // A lease guards against a REMOTE writer. Our own lease must not reject
      // this installation's plain writes (draft, title, streamed messages) —
      // those are the same user, and revision CAS already orders them.
      const held = await client.query(
        `SELECT 1 FROM conversation_leases WHERE conversation_id = $1
         AND owner_installation_id <> $2 AND expires_at > clock_timestamp()`,
        [conversationId, this.installationId]
      )
      if (held.rowCount) throw new StorageError('LEASE_HELD_BY_OTHER_DEVICE', 'Esta conversa possui outro writer ativo.')
      return
    }
    const valid = await client.query(
      `SELECT 1 FROM conversation_leases WHERE conversation_id = $1 AND owner_installation_id = $2
       AND token = $3 AND fencing_epoch = $4 AND expires_at > clock_timestamp()`,
      [conversationId, this.installationId, fence.token, fence.fencingEpoch]
    )
    if (!valid.rowCount) throw new StorageError('LEASE_HELD_BY_OTHER_DEVICE', 'Lease ou fencing token inválido.')
  }

  private async writeDeviceConversationState(
    client: PoolClient,
    conversationId: string,
    device: ConversationRecord
  ): Promise<void> {
    await this.writeDeviceStateParam(client, conversationId, encodePostgresJsonParam(normalizeJson(device)))
  }

  private async writeDeviceStateParam(client: PoolClient, conversationId: string, state: string): Promise<void> {
    await client.query(
      `INSERT INTO conversation_device_state(conversation_id, installation_id, state, revision)
       VALUES($1, $2, $3, 1)
       ON CONFLICT(conversation_id, installation_id) DO UPDATE SET state = EXCLUDED.state,
         revision = conversation_device_state.revision + 1, updated_at = clock_timestamp()`,
      [conversationId, this.installationId, state]
    )
  }

  private async writeProjectMapping(
    client: PoolClient,
    project: { projectId: string; signature: string; remoteGit: string | null },
    cwd: string
  ): Promise<string | null> {
    const { projectId, signature, remoteGit } = project
    if (!projectId || !signature) return null
    // DO NOTHING sem alvo cobre o id E a assinatura (as duas são únicas): duas
    // gravações simultâneas do mesmo projeto novo — a fila grava conversas em
    // paralelo — não estouram `projects_signature_key`. E sem DO UPDATE a cada
    // gravação de conversa: a linha do projeto (e a linha de change log que o
    // gatilho dela gera) só muda quando ganha o remote git.
    await client.query(
      `INSERT INTO projects(project_id, remote_git, signature) VALUES($1, $2, $3) ON CONFLICT DO NOTHING`,
      [projectId, remoteGit, signature]
    )
    if (remoteGit) {
      await client.query(
        `UPDATE projects SET remote_git = $2, updated_at = clock_timestamp() WHERE project_id = $1 AND remote_git IS NULL`,
        [projectId, remoteGit]
      )
    }
    if (cwd) {
      await client.query(
        `INSERT INTO project_devices(project_id, installation_id, local_path, signature)
         VALUES($1, $2, $3, $4)
         ON CONFLICT(project_id, installation_id) DO UPDATE SET local_path = EXCLUDED.local_path,
           signature = EXCLUDED.signature, updated_at = clock_timestamp()
         WHERE project_devices.local_path IS DISTINCT FROM EXCLUDED.local_path
            OR project_devices.signature IS DISTINCT FROM EXCLUDED.signature`,
        [projectId, this.installationId, cwd, signature]
      )
    }
    return projectId
  }

  private assertInitialized(): void {
    if (!this.initialized) throw new StorageError('STORAGE_OFFLINE', 'O repositório PostgreSQL está offline.', true)
  }

  private assertRevision(expected: number | undefined, actual: string | number | undefined, label: string): void {
    if (actual === undefined) {
      if (expected !== undefined && expected !== 0) throw new StorageError('REVISION_CONFLICT', `${label} não existe.`)
      return
    }
    if (expected === undefined || Number(expected) !== Number(actual)) {
      throw new StorageError('REVISION_CONFLICT', `${label} foi alterado por outra gravação.`)
    }
  }

  private watermark(values: VersionedKv[], conversations: VersionedConversation[]): string {
    return `postgres:${hashAggregate([
      ...values.map((entry) => ({ entity: `kv:${entry.scope}`, id: entry.key, contentHash: entry.contentHash })),
      ...conversations.map((entry) => ({ entity: 'conversation', id: entry.id, contentHash: entry.contentHash }))
    ])}`
  }

  private emit(changes: RepositoryChange[]): void {
    for (const handler of this.handlers) {
      try {
        handler(changes)
      } catch {
        // The durable change remains available in change_log. A consumer bug
        // must not be misclassified as a PostgreSQL outage.
      }
    }
  }
}
