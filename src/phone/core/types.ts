/**
 * O que a ponte do PC (src/main/remote/remoteServer.ts) devolve ao celular. Os
 * tipos de cada conversa vêm de @shared — o contrato é o mesmo dos dois lados;
 * aqui só o recorte que o celular lê.
 */
import type { ChatEvent, RateLimitStatus, RemoteConversation, RemotePairedDevice } from '@shared/ipc'
import type { ProjectColorMap } from '@shared/projectColor'
import type { TarefaVista } from '@shared/tarefas'

/** Uma conversa no `/api/state` (sem a lista de mensagens). */
export type ConvSummary = Omit<RemoteConversation, 'messages'> & { messageCount?: number }

export interface ModelOption {
  id: string
  label: string
}

/** Corpo de `GET /api/state`. Tudo opcional além da lista: PCs antigos mandam menos campos. */
export interface StateResponse {
  conversations: ConvSummary[]
  conversationPage?: import('@shared/remotePagination').ConversationPageInfo
  voiceReady?: boolean
  /** Vocabulário de reforço do ditado (um termo por item). PCs antigos não mandam. */
  vocabulary?: string[]
  skipPerms?: boolean
  models?: ModelOption[]
  modelEffort?: Record<string, string[]>
  effortLabels?: Record<string, string>
  usage?: Record<string, RateLimitStatus>
  projects?: string[]
  pairedDevice?: RemotePairedDevice | null
  relayState?: string
  /** Nome do PC (hostname do Windows): o nome padrão da filial no celular. PCs antigos não mandam. */
  pcName?: string
  /** Cor fixa de cada projeto por cwd (só as já detectadas no PC). PCs antigos não mandam. */
  projectColors?: ProjectColorMap
  /** Tarefas agendadas visíveis (a bolinha do chat e o selo da lista). PCs antigos não mandam. */
  tarefas?: TarefaVista[]
}

/** A mensagem do usuário como o PC guarda (UserMessage do renderer) mais o eco local do celular. */
export interface UserMsg {
  kind: 'user'
  id: string
  text: string
  images?: string[]
  files?: { name?: string; size?: number }[]
  canceled?: boolean
  injected?: boolean
  /** Eco local: ainda na fila do PC (a conversa estava ocupada). */
  queued?: boolean
  ts?: number
}

/** Uma mensagem do chat: evento do agente ou mensagem do usuário, com o resultado da ferramenta acoplado. */
export type ChatMsg = (ChatEvent | UserMsg) & {
  /** Todo item do feed tem id, menos alguns eventos de estado (ex.: `system`). */
  id?: string
  result?: { isError: boolean; text: string }
  answer?: boolean
  ts?: number
  /** Versão LEVE do histórico (entrada/resultado/pensamento cortados pelo PC): o detalhe inteiro vem no `/api/history-details` ao expandir. */
  light?: boolean
}

export type ToolUseMsg = Extract<ChatMsg, { kind: 'tool-use' }>

/** Corpo de `GET /api/history` e `/api/history-window`. PCs antigos mandam só `messages`. */
export interface HistoryResponse {
  messages?: ChatMsg[]
  /** Há mensagens mais antigas que a primeira devolvida (paginação `before=`). */
  hasOlder?: boolean
  /** Só na janela do mapa: há mensagens depois da última devolvida. */
  hasNewer?: boolean
  targetId?: string
}

/** Envelope do SSE `/api/events`. */
export interface BridgeEvent {
  convId: string
  event: ChatEvent | { kind: string; [k: string]: unknown }
}

export interface ImageAttachment {
  mediaType: string
  data: string
}

export interface FileAttachment {
  name: string
  mediaType: string
  data: string
  size: number
}

export interface SearchResult {
  id: string
  title: string
  cwd: string
  snippet: string
  messageId: string | null
  updatedAt: number
}

/** Aba Planos: contrato das rotas /api/planning/* e do aviso `planning-changed` (convId PLANNING_BRIDGE_CONV de @shared/planningRemote). */
export type {
  PlanningChangedEvent,
  RemotePlan,
  RemotePlanCreateRequest,
  RemotePlanCreateResponse,
  RemotePlanListResponse,
  RemotePlanMedia,
  RemotePlanResponse,
  RemotePlanSummary,
  RemotePlanningFailure
} from '@shared/planningRemote'

/** Tipo de um aviso curto (toast): cada um com a sua cor — sucesso verde, erro vermelho, aviso amarelo. */
export type ToastTipo = 'sucesso' | 'erro' | 'aviso'
