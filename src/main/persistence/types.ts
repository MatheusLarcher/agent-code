import type { SessionStore, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AppConfig, BoardItem, BoardItemEvent, BoardItemStatus, BoardReplyKind, BoardUso, TurnTimeTotals } from '../../shared/ipc'
import type { BoardPedidoInput } from '../board/boardPedido'

export type {
  BoardItem,
  BoardItemEvent,
  BoardItemEventActor,
  BoardItemEventKind,
  BoardItemOrigin,
  BoardItemStatus
} from '../../shared/ipc'
import type { HandoffEntrega, HandoffEnvio, HandoffEnvioStatus } from '../../shared/handoffTracking'

export type {
  HandoffEntrega,
  HandoffEntregaStatus,
  HandoffEnvio,
  HandoffEnvioStatus
} from '../../shared/handoffTracking'
import type { ConversationOrigins } from './postgresConversationOrigin'
import type { TransferRecords } from './transferRecords'
import type { BoardPrintRepository } from './boardPrintTypes'
import type { TarefaRepository } from './tarefaTypes'
import type { TelemetryBatchRepository } from './telemetryBatch'
import type { ConversationHashScope, PreparedConversation } from './writeQueue/conversationPrepare'
import type {
  ContextBlock,
  ContextSecretMask,
  ContextTurnModel,
  ContextTurnDetail,
  ContextTurnSummary,
  ContextUsageSnapshot
} from '../../shared/contextSnapshot'

export type StorageBackend = 'sqlite' | 'postgres'

export type StorageLifecycleState =
  | 'booting'
  | 'sqlite-ready'
  | 'testing-postgres'
  | 'activating-postgres'
  | 'postgres-ready'
  | 'postgres-offline'
  | 'deactivating-postgres'
  | 'switching-postgres'
  | 'restoring-postgres'
  | 'fatal'

export type StorageErrorCode =
  | 'HOST_UNREACHABLE'
  | 'AUTHENTICATION_FAILED'
  | 'TLS_VERIFICATION_FAILED'
  | 'MAINTENANCE_DB_UNAVAILABLE'
  | 'CREATE_DATABASE_DENIED'
  | 'SCHEMA_CHECKSUM_MISMATCH'
  | 'SCHEMA_TOO_NEW'
  | 'MIGRATION_VERIFICATION_FAILED'
  | 'STORAGE_OFFLINE'
  | 'LEASE_HELD_BY_OTHER_DEVICE'
  | 'SESSION_HANDOFF_INCOMPLETE'
  | 'SDK_SESSION_INCOMPATIBLE'
  | 'REVISION_CONFLICT'
  | 'INVALID_PERSISTED_DATA'
  | 'TRANSITION_IN_PROGRESS'
  /** Salvar outro servidor com a nuvem em uso (exige a troca com escolha de lado). */
  | 'CLOUD_SERVER_CHANGE'
  | 'CONNECTION_REFUSED'
  | 'CONNECTION_TIMEOUT'
  | 'DML_FAILED'
  | 'SECURE_STORAGE_UNAVAILABLE'
  | 'TASK_INVALID_TRANSITION'
  | 'TASK_FENCE_STALE'
  | 'LOCAL_POSTGRES_UNAVAILABLE'
  /** pg_dump/pg_restore falhou (backup, restauração ou cópia da troca). */
  | 'BACKUP_FAILED'

export class StorageError extends Error {
  constructor(
    readonly code: StorageErrorCode,
    message: string,
    readonly retryable = false,
    options?: { cause?: unknown }
  ) {
    super(message, options)
    this.name = 'StorageError'
  }
}

export interface StorageStatus {
  backend: StorageBackend
  state: StorageLifecycleState
  writable: boolean
  installationId: string
  targetDatabase: 'agent-code'
  hasPassword: boolean
  transitionStep?: string
  error?: {
    code: StorageErrorCode
    message: string
    retryable: boolean
  }
}

export type KvScope = 'global' | 'device'

export interface KvAddress {
  scope: KvScope
  key: string
}

export interface VersionedKv extends KvAddress {
  value: string
  revision: number
  contentHash: string
  updatedAt: string
}

export interface KvWrite extends KvAddress {
  value: string
  expectedRevision?: number
}

export type ConversationRecord = Record<string, unknown>

export interface VersionedConversation {
  id: string
  payload: ConversationRecord
  revision: number
  contentHash: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export interface ConversationWrite {
  id: string
  payload: ConversationRecord
  expectedRevision?: number
  lease?: LeaseFence
}

export interface ConversationDelete {
  id: string
  expectedRevision: number
  lease?: LeaseFence
}

/** Gravação da fila de gravação: o documento já foi preparado num worker. */
export interface PreparedConversationWrite {
  id: string
  prepared: PreparedConversation
  expectedRevision?: number
  lease?: LeaseFence
}

/** O que a fila precisa de volta de uma gravação: revisão e hash, nunca o payload. */
export interface ConversationWriteResult {
  id: string
  revision: number
  contentHash: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export interface LeaseFence {
  token: string
  fencingEpoch: number
}

export interface ConversationLease extends LeaseFence {
  conversationId: string
  ownerInstallationId: string
  expiresAt: string
}

export interface ApplicationSnapshot {
  backend: StorageBackend
  config: AppConfig
  kv: VersionedKv[]
  conversations: VersionedConversation[]
  watermark: string
}

export interface ExportSnapshot {
  backend: StorageBackend
  conversations: ConversationRecord[]
  watermark: string
}

export type RepositoryChangeEntity =
  | 'global-kv'
  | 'device-kv'
  | 'conversation'
  | 'lease'
  | 'project'
  | 'task'
  | 'memory'
  | 'board'

export interface RepositoryChange {
  changeId: string
  entity: RepositoryChangeEntity
  entityId: string
  revision?: number
  installationId?: string
}

export type RepositoryChangeHandler = (changes: RepositoryChange[]) => void

/** See `ConversationQueryDto` in shared/ipc.ts — same shape, main-side. `perProject`,
 *  `cwd` and `cwds` rank/filter LIVE conversations only (a tombstone must not occupy
 *  one of the N visible slots); `ids` honours `includeDeleted`. */
export interface ConversationQuery {
  includeDeleted?: boolean
  perProject?: number
  cwd?: string
  /** Restrict to these project folders. Combined with `perProject`, this is how the
   *  app opens: the first handful of projects come down, the rest follow em segundo
   *  plano. Empty array means "nenhum projeto" and returns nothing. */
  cwds?: string[]
  ids?: string[]
  /** Só o que os resumos leem: título, modo, datas, pedidos, respostas e caminhos de arquivo
   *  editado, sem saída de ferramenta. NUNCA grave de volta um payload lido assim.
   *  shortcut: só o PostgreSQL corta; o SQLite devolve o payload inteiro, cortar lá se ele voltar a ser o banco padrão. */
  digest?: boolean
}

export interface ProjectConversationCount {
  cwd: string
  total: number
  /** Newest `updated_at` among the project's live conversations (ISO 8601). Lets the
   *  app order projects — and decide which ones to load first — without reading a
   *  single conversation payload. */
  updatedAt: string
}

// ---------------------------------------------------------------------------
// Task ledger (tasks / task_steps / task_deliverables / task_events)
// ---------------------------------------------------------------------------

export type TaskStatus = 'pending' | 'running' | 'blocked' | 'review' | 'done' | 'failed' | 'cancelled'
export type StepKind = 'analyze' | 'implement' | 'verify' | 'review' | 'handoff'
export type DeliverableKind = 'diff' | 'test_run' | 'note' | 'file' | 'screenshot'

/** Globs relative to `projectCwd` the task's writer may (and may not) touch. */
export interface WriteScope {
  allow: string[]
  deny: string[]
}

export interface Task {
  id: string
  conversationId: string | null
  projectCwd: string
  title: string
  goal: string
  acceptance: string[]
  status: TaskStatus
  ownerAgent: string | null
  writeScope: WriteScope
  parentTaskId: string | null
  attempts: number
  maxAttempts: number
  leaseToken: string | null
  leaseExpiresAt: string | null
  fencingEpoch: number
  revision: number
  createdAt: string
  updatedAt: string
}

export interface TaskStep {
  id: string
  taskId: string
  seq: number
  kind: StepKind
  status: TaskStatus
  agent: string | null
  sdkSessionId: string | null
  startedAt: string
  finishedAt: string | null
  error: Record<string, unknown> | null
  revision: number
  createdAt: string
  updatedAt: string
}

export interface TaskDeliverable {
  id: string
  taskId: string
  stepId: string | null
  kind: DeliverableKind
  summary: string
  payloadPath: string | null
  payloadHash: string | null
  verified: boolean
  verifiedBy: string | null
  revision: number
  createdAt: string
  updatedAt: string
}

export interface TaskEvent {
  id: string
  taskId: string
  stepId: string | null
  at: string
  kind: string
  data: Record<string, unknown>
}

export interface TaskCreate {
  id?: string
  conversationId?: string | null
  projectCwd: string
  title: string
  goal: string
  acceptance?: string[]
  writeScope?: Partial<WriteScope>
  parentTaskId?: string | null
  maxAttempts?: number
}

/** A claim is a lease on a `pending` task: token + epoch fence every later write. */
export interface TaskClaim extends LeaseFence {
  task: Task
  expiresAt: string
}

export interface TaskTransition {
  taskId: string
  from: TaskStatus
  to: TaskStatus
  /** Required while a live lease exists; must match token + epoch (`TASK_FENCE_STALE`). */
  fence?: LeaseFence
  agent?: string
  reason?: string
}

export interface TaskStepAppend {
  taskId: string
  kind: StepKind
  agent?: string | null
  sdkSessionId?: string | null
  fence?: LeaseFence
}

export interface TaskStepFinish {
  stepId: string
  status: Exclude<TaskStatus, 'pending' | 'running'>
  error?: Record<string, unknown> | null
  fence?: LeaseFence
}

export interface TaskDeliverableAdd {
  taskId: string
  stepId?: string | null
  kind: DeliverableKind
  summary: string
  payloadPath?: string | null
  payloadHash?: string | null
  verified?: boolean
  verifiedBy?: string | null
  fence?: LeaseFence
}

export interface TaskEventAppend {
  taskId: string
  stepId?: string | null
  kind: string
  data?: Record<string, unknown>
}

export interface TaskQuery {
  status?: TaskStatus | TaskStatus[]
  projectCwd?: string
  /**
   * Todos os caminhos que são o MESMO projeto (este PC + os outros que já
   * gravaram a identidade). Vence `projectCwd` quando presente: é o que faz a
   * fila do projeto ser uma só num PostgreSQL compartilhado, em vez de uma por
   * máquina. Lista vazia significa "nenhum projeto" e não devolve nada.
   */
  projectCwds?: string[]
  conversationId?: string
  parentTaskId?: string | null
  ids?: string[]
  limit?: number
}

/** Caminho local ↔ identidade estável do projeto (git remote + commit raiz). */
export interface ProjectIdentityRow {
  projectCwd: string
  projectId: string
  signature: string
  updatedAt: string
}

/**
 * Vínculo entre uma tarefa do ledger e um cartão do quadro. `taskId` é a
 * chave — uma tarefa aponta para no máximo um cartão — então vincular de novo
 * é upsert: reescreve o cartão de destino, não é rejeitado. É o mesmo
 * comportamento de `recordProjectIdentity`, e evita que um vínculo obsoleto
 * (ex.: o executor recriou o cartão) trave a tarefa para sempre.
 */
export interface TaskBoardLink {
  taskId: string
  boardItemId: string
  linkedBy: 'agent' | 'po'
  createdAt: string
}

export interface TaskBoardLinkWrite {
  taskId: string
  boardItemId: string
  linkedBy: 'agent' | 'po'
}

/**
 * Narrows what a claim may pick. Without it the oldest `pending` task of ANY
 * project would be handed out — a supervisor in project A would silently take
 * work meant for project B.
 */
export interface TaskClaimFilter {
  projectCwd?: string
  /** Como em `TaskQuery`: os caminhos equivalentes do mesmo projeto. Vence `projectCwd`. */
  projectCwds?: string[]
  taskId?: string
}

export interface TaskRepository {
  createTask(input: TaskCreate): Promise<Task>
  /** Oldest `pending` task (within `filter`) without a live lease, or `null`. Atomic: two claimants never share a task. */
  claimTask(agentId: string, filter?: TaskClaimFilter): Promise<TaskClaim | null>
  renewTaskLease(taskId: string, fence: LeaseFence): Promise<TaskClaim>
  transitionTask(input: TaskTransition): Promise<Task>
  appendTaskStep(input: TaskStepAppend): Promise<TaskStep>
  finishTaskStep(input: TaskStepFinish): Promise<TaskStep>
  addTaskDeliverable(input: TaskDeliverableAdd): Promise<TaskDeliverable>
  appendTaskEvent(input: TaskEventAppend): Promise<TaskEvent>
  /** Registra (upsert) o caminho local deste PC sob a identidade estável do projeto. */
  recordProjectIdentity(row: Omit<ProjectIdentityRow, 'updatedAt'>): Promise<void>
  /** Todos os caminhos locais já registrados sob a mesma identidade, em qualquer PC. */
  projectCwdsForIdentity(projectId: string): Promise<string[]>
  /** Vincula (upsert) uma tarefa do ledger a um cartão do quadro. */
  linkTaskToBoardItem(input: TaskBoardLinkWrite): Promise<void>
  /** `task_id -> board_item_id` para as tarefas informadas que têm vínculo; as
   *  sem vínculo simplesmente não aparecem no mapa. Uma query só, nunca N+1. */
  boardItemIdsForTasks(taskIds: string[]): Promise<Map<string, string>>
  getTask(taskId: string): Promise<Task | null>
  listTasks(query?: TaskQuery): Promise<Task[]>
  listTaskSteps(taskId: string): Promise<TaskStep[]>
  listTaskDeliverables(taskId: string): Promise<TaskDeliverable[]>
  listTaskEvents(taskId: string): Promise<TaskEvent[]>
}

// ---------------------------------------------------------------------------
// Quadro de tarefas do agente (board_items)
// ---------------------------------------------------------------------------

/** Um cartão do snapshot do CLI, já resolvido para o formato do quadro. */
export interface BoardSourceItem {
  sourceId: string
  title: string
  status: BoardItemStatus
  activeForm: string | null
  seq: number
}

/**
 * O snapshot inteiro de UMA conversa. É substituição, não incremento: o CLI
 * reescreve a lista toda, então o que sumiu do snapshot sumiu de verdade.
 *
 * Um cuidado que a implementação precisa honrar: snapshot vazio **não** apaga
 * o quadro. "Esta sessão nunca usou tarefas" e "o plano agora está vazio" são
 * indistinguíveis na leitura, e tratar o primeiro como o segundo torraria o
 * quadro inteiro de uma conversa por causa de uma leitura sem sorte.
 */
export interface BoardSyncInput {
  projectId: string
  projectCwd: string
  conversationId: string
  items: BoardSourceItem[]
  /**
   * A lista de onde veio o snapshot (`taskListKey`; os `sourceId` levam o prefixo
   * `<list>:`). O que sumiu do snapshot é apagado, MENOS os cartões concluídos de
   * outra lista: retomar a conversa noutra sessão ou noutro PC começa uma lista
   * nova, e o feito antes não pode sumir do quadro. Vazio = uma lista só (antes).
   */
  list?: string
}

/** Escrita do PO. Só os campos dele; `undefined` deixa como está, `null` limpa. */
export interface BoardPoWrite {
  id: string
  poTitle?: string | null
  poNote?: string | null
  poStatus?: BoardItemStatus | null
  /** Obrigatório quando `poStatus` muda: é o que aparece na trilha do cartão. */
  poReason?: string | null
  /** Quem fez a escrita, para o evento do histórico. Padrão `'po'` quando
   *  omitido — preserva quem já chama sem este campo. O drag-and-drop do
   *  usuário passa `'user'`: é um terceiro tipo de escritor, distinto do PO.
   *  As regras determinísticas (fim de turno, retomada) passam `'system'`. */
  actor?: 'po' | 'user' | 'system'
  /** O que o usuário precisa fazer (`BoardItem.poUserAction`): `null` limpa. Omitido,
   *  mantém — MENOS quando `poStatus` vem junto: trocar o status limpa (ver
   *  `nextBoardUserAction`). Banco sem a coluna ignora o campo. */
  userAction?: string | null
  /** O controle do cartão para a ação (`BoardItem.poReplyKind`). Sem ação, ou com
   *  ação nova sem ele, fica `null` (ver `nextBoardReplyKind`). */
  replyKind?: BoardReplyKind | null
  /** Nota do evento quando ela não é o `poReason` gravado — o TITULO que não
   *  pode apagar o motivo do fim de turno leva a própria justificativa aqui. */
  eventNote?: string | null
  /**
   * Pré-condição conferida contra o cartão lido DENTRO da transação da escrita,
   * com a linha travada. Falsa: nada é gravado (nem evento) e volta o cartão
   * como está. Existe para a escrita decidida sobre uma leitura anterior (a
   * promoção da retomada) não passar por cima de quem gravou no meio — uma
   * releitura antes de escrever ainda deixaria a janela aberta.
   */
  onlyIf?: (current: BoardItem) => boolean
}

/** Quem dispensou/restaurou e por quê — vai para o evento do histórico. */
export interface BoardDismissBy {
  actor: 'po' | 'user' | 'system'
  note: string
}

/** Cartão que o agente nunca declarou, criado pelo PO. */
export interface BoardPoCreate {
  projectId: string
  projectCwd: string
  conversationId: string
  title: string
  status: BoardItemStatus
  reason: string
  /** A pendência aponta para o cartão de origem (ver `BoardItem.parentId`).
   *  Banco sem a coluna ignora o campo em vez de falhar. */
  parentId?: string | null
  /** O que o usuário precisa fazer (`BoardItem.poUserAction`); mesma regra de
   *  banco sem a coluna. */
  userAction?: string | null
  /** O controle para a ação (`BoardItem.poReplyKind`); só vale com `userAction`. */
  replyKind?: BoardReplyKind | null
  /** O resumo curto do cartão (`BoardItem.poNote`): do que se trata, em uma frase. */
  note?: string | null
}

export interface BoardQuery {
  /** Caminhos equivalentes do MESMO projeto. Lista vazia = nenhum projeto. */
  projectIds: string[]
  conversationId?: string
  includeDismissed?: boolean
}

export interface BoardRepository {
  /** Aplica o snapshot de uma conversa preservando os campos do PO. */
  syncBoardItems(input: BoardSyncInput): Promise<BoardItem[]>
  listBoardItems(query: BoardQuery): Promise<BoardItem[]>
  /** Um cartão pelo id, ou `null` se não existir. Usado pelo drag-and-drop
   *  para decidir a ação (enviar/interromper) a partir do status ATUAL, antes
   *  de escrever — sem repetir a busca por (projectId, conversationId) que
   *  `listBoardItems` exige. */
  getBoardItem(id: string): Promise<BoardItem | null>
  applyBoardPo(input: BoardPoWrite): Promise<BoardItem>
  createBoardPoItem(input: BoardPoCreate): Promise<BoardItem>
  /** `by` omitido: actor `'system'`, sem nota (compatível com quem já chamava). */
  dismissBoardItem(id: string, dismissed: boolean, by?: BoardDismissBy): Promise<BoardItem>
  /** Apaga dispensas automáticas repetidas em sequência (só o PostgreSQL; ver postgresRepository). */
  pruneRepeatedDismissals?(note: string): Promise<number>
  /** A linha do tempo de um cartão, em ordem cronológica. */
  listBoardItemEvents(boardItemId: string): Promise<BoardItemEvent[]>
  /** Cartão de pedido: cria (cardId null) ou troca o checklist (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md).
   *  Opcional para os dublês de teste; os dois repositórios reais têm. */
  upsertBoardPedido?(input: BoardPedidoInput): Promise<BoardItem>
  /** Une as memórias e skills usadas ao `usou` do cartão. */
  addBoardUso?(id: string, uso: BoardUso): Promise<void>
}

// ---------------------------------------------------------------------------
// Memory service (memory_entries / memory_proposals)
// ---------------------------------------------------------------------------

export type MemoryScope = 'user' | 'project' | 'domain'
export type MemoryEntryStatus = 'active' | 'retired'
export type MemoryProposalOp = 'create' | 'update' | 'retire'
export type MemoryProposalStatus = 'pending' | 'applied' | 'rejected' | 'conflict'

export interface MemoryOrigin {
  originConversationId: string | null
  originMessageId: string | null
  originAgent: string | null
}

/** One Markdown memory. The database row is the source; the file under
 *  `memories/<relPath>` and the bullet in `MEMORY.md` are projections. */
export interface MemoryEntry extends MemoryOrigin {
  id: string
  relPath: string
  title: string
  hook: string
  scope: MemoryScope
  projectCwd: string | null
  domain: string | null
  body: string
  bodyHash: string
  revision: number
  status: MemoryEntryStatus
  supersedesId: string | null
  createdAt: string
  updatedAt: string
}

/** Keyed by `relPath`. `expectedRevision` 0 inserts; otherwise it is a CAS on
 *  the current revision (`REVISION_CONFLICT` when it moved). */
export interface MemoryEntryWrite extends Partial<MemoryOrigin> {
  relPath: string
  title: string
  hook: string
  scope: MemoryScope
  projectCwd?: string | null
  domain?: string | null
  body: string
  status: MemoryEntryStatus
  supersedesId?: string | null
  expectedRevision: number
}

export interface MemoryProposal extends MemoryOrigin {
  id: string
  entryId: string | null
  op: MemoryProposalOp
  relPath: string
  title: string | null
  hook: string | null
  body: string | null
  scope: MemoryScope
  projectCwd: string | null
  domain: string | null
  status: MemoryProposalStatus
  reason: string | null
  proposedBy: string
  expectedRevision: number | null
  attempts: number
  leaseToken: string | null
  leaseExpiresAt: string | null
  createdAt: string
  updatedAt: string
}

/** Already validated by `MemoryService.propose`; the repository only stores it. */
export interface MemoryProposalCreate extends Partial<MemoryOrigin> {
  id?: string
  op: MemoryProposalOp
  relPath: string
  title?: string | null
  hook?: string | null
  body?: string | null
  scope: MemoryScope
  projectCwd?: string | null
  domain?: string | null
  proposedBy: string
  expectedRevision?: number | null
}

export interface MemoryProposalClaim {
  proposal: MemoryProposal
  token: string
  expiresAt: string
}

export type MemoryProposalSettle =
  | { proposalId: string; token: string; outcome: 'applied'; entry: MemoryEntryWrite }
  | { proposalId: string; token: string; outcome: 'conflict' | 'rejected'; reason: string }
  /** Back to `pending` (transient failure); the lease is released. */
  | { proposalId: string; token: string; outcome: 'requeue'; reason: string }

export interface MemoryProposalQuery {
  status?: MemoryProposalStatus | MemoryProposalStatus[]
  limit?: number
}

export interface MemoryRepository {
  listMemoryEntries(query?: { status?: MemoryEntryStatus }): Promise<MemoryEntry[]>
  getMemoryEntryByPath(relPath: string): Promise<MemoryEntry | null>
  writeMemoryEntry(write: MemoryEntryWrite): Promise<MemoryEntry>
  enqueueMemoryProposal(input: MemoryProposalCreate): Promise<MemoryProposal>
  /** Oldest `pending` proposal without a live lease, leased to the caller; `null` when none. Increments `attempts`. */
  claimMemoryProposal(): Promise<MemoryProposalClaim | null>
  /** Finishes a claimed proposal. Applied requires a matching entry CAS; write and settlement commit atomically. */
  settleMemoryProposal(input: MemoryProposalSettle): Promise<MemoryProposal>
  listMemoryProposals(query?: MemoryProposalQuery): Promise<MemoryProposal[]>
  /** Removes a settled (`conflict`/`rejected`) proposal row. Returns false when it does not exist.
   * Never touches the referenced entry; `pending`/`applied` proposals are refused. */
  deleteMemoryProposal(id: string): Promise<boolean>
}

// ---------------------------------------------------------------------------
// Árvore de consumo de tokens por chamada de LLM (llm_calls / llm_usage_totals)
// ---------------------------------------------------------------------------

/** Uma chamada real ao modelo — uma linha por mensagem `assistant` do stream,
 *  atribuída ao nó da árvore de delegação (`nodeId`) que a originou. Ver
 *  docs/superpowers/specs/2026-09-19-arvore-consumo-tokens-design.md. */
export interface LlmCall {
  id: string
  convId: string
  /** Nasce quando o usuário envia uma mensagem; é o `nodeId` do nó-raiz do turno. */
  turnId: string
  /** `id` do tool-use que abriu este nó (subagente), ou `turnId` na raiz. */
  nodeId: string
  /** `null` na raiz (delegou o agente principal); `nodeId` de outro nó quando
   *  quem delegou foi um subagente — dá profundidade arbitrária à árvore. */
  parentNodeId: string | null
  subagentType: string | null
  taskDescription: string | null
  /** Ordem desta chamada dentro do nó (um subagente troca várias mensagens). */
  seq: number
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** `null` quando não há tabela de preço confiável para o modelo — nunca estimado. */
  costUsd: number | null
  inputPreview: string | null
  outputPreview: string | null
  createdAt: string
}

export interface LlmCallInsert {
  id?: string
  convId: string
  turnId: string
  nodeId: string
  parentNodeId?: string | null
  subagentType?: string | null
  taskDescription?: string | null
  seq: number
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  costUsd?: number | null
  inputPreview?: string | null
  outputPreview?: string | null
}

/** Replacement values for usage initially unavailable on streamed assistant messages. */
export interface LlmCallUsageUpdate {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  costUsd?: number | null
}

/** Agregado incremental, atualizado (upsert) na mesma escrita de `insertLlmCall` —
 *  não depende da poda de 15 dias rodar para estar correto, e sobrevive a ela. */
export interface LlmUsageTotal {
  convId: string
  /** Data (UTC, `YYYY-MM-DD`) de `createdAt` da chamada agregada. */
  day: string
  model: string
  /** `null` agrega o agente principal (raiz), sem subagente. */
  subagentType: string | null
  sumInput: number
  sumOutput: number
  sumCacheRead: number
  sumCacheWrite: number
  sumCost: number | null
  callCount: number
}

export interface TokenUsageRepository {
  /** Grava a chamada e incrementa `llm_usage_totals` na mesma escrita (atômico). */
  insertLlmCall(input: LlmCallInsert): Promise<LlmCall>
  /** Replaces usage for an existing call and applies only the delta to totals. */
  updateLlmCall(id: string, usage: LlmCallUsageUpdate): Promise<LlmCall | null>
  /** Todas as chamadas de uma conversa, em ordem cronológica — para reconstruir a árvore. */
  listLlmCalls(convId: string): Promise<LlmCall[]>
  /** Os totais agregados de uma conversa (sobrevivem à poda de `llm_calls`). */
  listLlmUsageTotals(convId: string): Promise<LlmUsageTotal[]>
  /** Grava a duração de um turno concluído (um registro por `result`). */
  insertTurnTime(input: TurnTimeInsert): Promise<void>
  /** Soma e contagem dos turnos gravados de uma conversa. */
  turnTimeTotals(convId: string): Promise<TurnTimeTotals>
}

export interface TurnTimeInsert {
  convId: string
  turnId: string | null
  durationMs: number
}

// ---------------------------------------------------------------------------
// Histórico do contexto entregue ao agente (context_turn / context_blob)
// ---------------------------------------------------------------------------

/**
 * Um turno a gravar. `blocks[].text` já vem MASCARADO (senhas nunca chegam
 * aqui); o repositório comprime cada texto distinto em `context_blob` (chave =
 * `hash`, gravado uma vez só) e guarda em `context_turn.blocks_json` só as
 * referências. Gravar de novo o mesmo `(convId, turnId)` substitui o turno
 * (início → fim do turno).
 */
export interface ContextTurnWrite {
  convId: string
  turnId: string
  pc: string
  startedAt: number
  model: string
  /** Modelos que responderam (ver ContextTurnSummary.models). */
  models: ContextTurnModel[]
  provider: ContextTurnSummary['provider']
  request: string
  memoriesSent: string[]
  complete: boolean
  blocks: ContextBlock[]
  usage: ContextUsageSnapshot | null
  secrets: ContextSecretMask[]
}

export interface ContextHistoryRepository {
  saveContextTurn(write: ContextTurnWrite): Promise<void>
  /** Os `limit` turnos mais recentes da conversa (mais novo primeiro). */
  listContextTurns(convId: string, limit: number): Promise<ContextTurnSummary[]>
  /** O turno com os textos descomprimidos; `null` se não existe. */
  readContextTurn(convId: string, turnId: string): Promise<ContextTurnDetail | null>
  /** Apaga os turnos da conversa (os blobs órfãos saem na poda). */
  deleteContextTurns(convId: string): Promise<number>
  /** Remove blobs que nenhum turno referencia. Devolve quantos saíram. */
  pruneOrphanContextBlobs(): Promise<number>
}

export type AgentInputQueueStatus = 'pending' | 'processing'

export interface AgentInputQueueItem {
  id: number
  conversationId: string
  messageUuid: string
  message: SDKUserMessage
  sequence: number
  status: AgentInputQueueStatus
  attemptCount: number
  availableAt: string
  processingStartedAt: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface AgentInputQueueRepository {
  enqueueAgentInput(conversationId: string, message: SDKUserMessage, messageUuid?: string): Promise<AgentInputQueueItem>
  claimNextAgentInput(conversationId: string): Promise<AgentInputQueueItem | null>
  completeAgentInput(id: number): Promise<void>
  requeueAgentInput(id: number, error?: string): Promise<void>
  recoverAgentInput(conversationId?: string): Promise<number>
  listAgentInputs(conversationId: string): Promise<AgentInputQueueItem[]>
}

/** Um item da fila de espera de uma conversa. `payload` é o item do renderer
 *  (texto, anexos), opaco para o main. */
export interface ConversationOutboxItem {
  conversationId: string
  id: string
  payload: unknown
}

export interface ConversationOutboxRepository {
  /** Todas as filas, por conversa e na ordem de envio. */
  listConversationOutbox(): Promise<ConversationOutboxItem[]>
  /** Troca a fila inteira de UMA conversa (vazia = apaga). */
  replaceConversationOutbox(conversationId: string, items: ReadonlyArray<{ id: string; payload: unknown }>): Promise<void>
}

// ---------------------------------------------------------------------------
// Registro dos envios de handoff (handoff_envios + handoff_entregas). Regra
// pura em src/main/handoffTracking/handoffModel.ts; SQL em sqliteHandoff.ts e
// postgresHandoff.ts.
// ---------------------------------------------------------------------------

/** Um prompt a registrar. Ids, hash do conteúdo, totais, status `na_fila` e
 *  `criado_em` são gerados pelo repositório. */
export interface HandoffEnvioCreate {
  planSlug: string
  planTitulo: string
  projectId: string
  projectCwd: string
  conversationId: string
  conversationTitle: string
  arquivo: string
  ordem: number
  loteId: string
  conteudo: string
  /** Uma por etapa declarada, na ordem; `estimativaPlano` é COPIADA do roteiro. */
  entregas: { etapaId: string; etapaTitulo: string; estimativaPlano: number | null }[]
}

export interface HandoffEnvioQuery {
  ids?: string[]
  conversationId?: string
  projectIds?: string[]
  statuses?: HandoffEnvioStatus[]
  /** Padrão 200, teto 1000. */
  limit?: number
}

/** `undefined` = não mexe; `null` limpa o campo anulável. */
export type HandoffEnvioPatch = Partial<
  Pick<
    HandoffEnvio,
    | 'status'
    | 'motivo'
    | 'enviadoEm'
    | 'iniciadoEm'
    | 'concluidoEm'
    | 'atrasado'
    | 'conversationTitle'
    // A faixa "Próximos prompts" (só envio que ainda não saiu): reordenar e editar.
    | 'ordem'
    | 'conteudo'
    | 'conteudoHash'
    // A pasta ganhou commit/origin depois do envio (handoffAdoption.ts).
    | 'projectId'
  >
>

export type HandoffEntregaPatch = Partial<
  Pick<
    HandoffEntrega,
    | 'status'
    | 'motivo'
    | 'atrasada'
    | 'boardItemId'
    | 'auditada'
    | 'corrigidoPor'
    | 'corrigidoEm'
    | 'iniciadaEm'
    | 'concluidaEm'
    | 'tempoCorridoMs'
    | 'estimativaAgente'
    | 'estimativaAgenteMotivo'
    | 'estimativaAgenteEm'
    | 'aviso80Em'
    | 'aviso100Em'
  >
>

/** Incremento de tempo (ms inteiros >= 0) do envio e de entregas dele. */
export interface HandoffTimeAdd {
  envioId: string
  ativoMs?: number
  retrabalhoMs?: number
  entregas?: { id: string; ativoMs?: number; retrabalhoMs?: number }[]
}

export interface HandoffRepository {
  /** UMA transação: os envios e as entregas de todos entram juntos ou nenhum. */
  createHandoffEnvios(input: HandoffEnvioCreate[]): Promise<HandoffEnvio[]>
  /** Com as entregas por ordem; envios por `criado_em` DESC, `ordem` ASC. */
  listHandoffEnvios(query: HandoffEnvioQuery): Promise<HandoffEnvio[]>
  /** Lança se o envio não existe. */
  updateHandoffEnvio(id: string, patch: HandoffEnvioPatch): Promise<HandoffEnvio>
  /** Devolve o envio-pai com as entregas. Lança se a entrega não existe. */
  updateHandoffEntrega(id: string, patch: HandoffEntregaPatch): Promise<HandoffEnvio>
  /** Incremento atômico (`col = col + ?`) numa transação. Lança se o envio, ou
   *  uma entrega dele, não existe. */
  addHandoffTime(input: HandoffTimeAdd): Promise<void>
}

export interface PersistenceRepository
  extends TaskRepository,
    MemoryRepository,
    BoardRepository,
    TokenUsageRepository,
    TelemetryBatchRepository,
    ContextHistoryRepository,
    AgentInputQueueRepository,
    ConversationOutboxRepository,
    HandoffRepository,
    BoardPrintRepository,
    TarefaRepository {
  readonly backend: StorageBackend

  initialize(): Promise<void>
  close(): Promise<void>

  loadSnapshot(): Promise<ApplicationSnapshot>
  /** "Dá para ler este backend?" — sonda LIMITADA, para abrir um backend que já
   * está confirmado. Toca as mesmas tabelas que o app usa (KV + conversas) sem
   * baixar nenhum payload. A releitura completa do `loadSnapshot()` continua
   * sendo obrigatória nas TRANSIÇÕES de backend, onde o que se verifica é que os
   * dados importados voltam inteiros — aqui não há importação para verificar, e
   * com PostgreSQL remoto essa leitura custava dezenas de MB antes da janela. */
  verifyReadable(): Promise<void>
  /** Full task/memory export, including history and retired entries. Atomic;
   * rejects live leases and strips expired tokens using the source DB clock. */
  loadTransferRecords(): Promise<TransferRecords>
  getKv(address: KvAddress): Promise<VersionedKv | null>
  /** Várias chaves do MESMO escopo em uma consulta. Chave ausente simplesmente
   * não aparece no resultado. Existe pelo boot: a configuração tem uma dúzia de
   * campos e, um `getKv` por campo, cada um é uma ida e volta à rede. */
  getKvMany(scope: KvScope, keys: string[]): Promise<VersionedKv[]>
  setKv(write: KvWrite): Promise<VersionedKv>

  loadConversations(options?: ConversationQuery): Promise<VersionedConversation[]>
  /** Live (non-deleted) conversation count per project folder — the sidebar
   *  badge stays truthful while only the first page of each project is loaded. */
  countConversationsByProject(): Promise<ProjectConversationCount[]>
  /** Como acima, mas pela pasta de cada conversa: subpastas do mesmo repositório git
   *  (ex.: 2D-Hub/video e 2D-Hub/infra) contam separado. Sem ela, vale a de cima. */
  countConversationsByFolder?(): Promise<ProjectConversationCount[]>
  /** De qual PC veio cada conversa (postgresConversationOrigin.ts). Só no PostgreSQL. */
  conversationOrigins?(ids: readonly string[]): Promise<ConversationOrigins>
  upsertConversation(write: ConversationWrite): Promise<VersionedConversation>
  /** Como este backend calcula o `content_hash` da conversa (a fila compara com ele). */
  readonly conversationHashScope: ConversationHashScope
  /** Caminho da fila de gravação: sem normalizar nem calcular hash aqui (veio pronto
   *  do worker) e sem baixar o payload de volta. */
  writeConversation(write: PreparedConversationWrite): Promise<ConversationWriteResult>
  deleteConversation(input: ConversationDelete): Promise<VersionedConversation>
  /** Compatibility bridge for the current renderer; removed after per-record IPC lands. */
  replaceAllConversations(records: ConversationRecord[]): Promise<void>

  readExportSnapshot(): Promise<ExportSnapshot>
  createSessionStore(conversationId: string): SessionStore
  /** Store para o REPARO do espelho (replay do transcript local) que não duplica
   *  entradas sem uuid. Ausente: quem repara embrulha `createSessionStore` com
   *  `replayDedupStore` (replayDedup.ts). */
  createSessionReplayStore?(conversationId: string): SessionStore
  sessionResumeReady(conversationId: string, sessionId: string): Promise<boolean>
  markSessionResumeReady(conversationId: string, sessionId: string, ready: boolean, verifiedHash?: string): Promise<void>

  acquireConversationLease(conversationId: string): Promise<ConversationLease>
  renewConversationLease(lease: ConversationLease): Promise<ConversationLease>
  releaseConversationLease(lease: ConversationLease): Promise<void>

  subscribe(handler: RepositoryChangeHandler): () => void
}
