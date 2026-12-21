import { SessionTiming } from './sessionTiming'
import { query, type FastModeDisabledReason, type FastModeState, type McpServerConfig, type Options, type PermissionResult, type SDKMessage, type SDKUserMessage, type SessionStore } from '@anthropic-ai/claude-agent-sdk'
import { fastModeNotice } from './fastModeNotice'
import { AsyncQueue } from './asyncQueue'
import { createAppMcpServer, APP_CALL_HINT, APP_PRINT_HINT, APP_RESTART_HINT, READ_PDF_DENY_REASON, ENABLE_REA_TOOL, ENABLE_ANDROID_TOOL, ASK_FREE_TOOL } from './appTools'
import { cloudToolDeps, runCloudTool } from './cloudTool'
import { CallIds, emitOfficeCall } from './officeCallRuntime'
import { taskListKey } from './board/boardModel'
import { attachPrintFromAgent } from './board/printRuntime'
import { OFFICE_CALL_TOOL } from '../shared/officeCall'
import { appRestart } from './appRestartRuntime'
import { UPDATE_HOLD_MESSAGE } from './appRestart'
import type { RestartActivity } from './appRestart'
import { isUsageExhausted, sdkUsageExhausted } from './providerQuota'
import { claudeAuthExpiry, isClaudeAuthFailure } from './authExpiry'
import { stallAbortText, stallSuppressed, stallVerdict, STALL_POLL_MS } from './stallWatch'
import { apiRetryFrom, cliNoticeText } from './cliNotices'
import { RefusalBubbleIndex, refusalFallbackEvents, refusalFallbackFrom } from './refusalFallback'
import { promptSuggestionFrom } from './promptSuggestion'
import type { ApiRetryState } from '../shared/apiRetry'
import { logSession } from './sessionLog'
import { ToolInputStreams, type RawStreamEvent } from './toolInputStream'
import { ThinkingStreams } from './thinkingStream'
import { withTodoTools } from './todoToolsEnv'
import { AgentTaskTranslator } from './agentTasks'
import { takeSendStopped, UserStopFence } from './userStopFence'
import { PLAN_SUGGEST_TOOL_FULL, PlanSuggestGate, planSuggestAllowed } from './planSuggest'
import { MirrorRepair, MIRROR_REPAIR_SEND_TIMEOUT_MS, mirrorRepairText } from './mirrorRepair'
import { composeRequestContext, composeUserPrompt } from './promptEnvelope'
import { presenceRemove, presenceSnapshot, presenceUpdate, recentTopics, renderCrossConversation, renderTopics, renderWorkingNow } from './crossConversation'
import { loadRecentHistory } from './recentHistory'
import type { BrowserController } from './browserController'
import { createBrowserMcpServer } from './browserTools'
import { withoutUserSettings } from './devHooks'
import { createAndroidMcpServer } from './android/androidTools'
import { androidSessionFor } from './android/androidSession'
import { controlHintFor, createWindowsControlMcpServer } from './windowsControl/tools'
import { mensagemControleDesativado } from './windowsControl/helperCommand'
import { windowsControl } from './windowsControl/service'
import { createChromeMcpServer } from './chromeBridge/tools'
import { reaMcpConfig } from './reaMcp'
import { ghidraPreparer } from './ghidra/ghidraEnv'
import { chromeBridge, chromeTabMemory } from './chromeBridge/state'
import { CHROME_CONTROL_HINT, CHROME_ENABLED_NOTE } from './chromeBridge/hint'
import { CHROME_DISABLED_MESSAGE, chromeGateDecision } from './chromeBridge/gate'
import { SUPORTE_SERVIDOR_INTERNO } from '../shared/suporteRemoto'
import { remotoGateDecision, remotoPreToolDecision } from './suporteRemoto/gate'
import { REMOTO_HINT } from './suporteRemoto/hint'
import { ligarSessaoDoAgente, servidorSuporteDaConversa, suporteAtivado, suporteRemoto } from './suporteRemoto/runtime'
import type { LigacaoSuporte } from './suporteRemoto/sessaoMcp'
import { loadConfig } from './config'
import { getCacheInfo } from './store'
import { localLeftoversSettled } from './localLeftovers'
import { memoryWriteDenial } from './memory/memoryPaths'
import { createMemoryMcpServer } from './memory/memoryTools'
import { createTaskMcpServer } from './tasks/taskTools'
import { taskLedger } from './tasks/taskRuntime'
import { tarefasServico } from './tarefas/runtime'
import { createAvisosMcpServer } from './tarefas/avisosMcp'
import { fundoStore } from './fundo/runtime'
import { FundoAutomatico } from './fundo/tarefaSdk'
import { LacoFerramenta } from './lacoFerramenta'
import { QuestionCards, RESPOSTA_LIVRE_PREFIXO, abrirPerguntaLivre } from './questionCards'
import { createFundoMcpServer } from './fundo/fundoMcp'
import { lembreteFundo } from './fundo/lembrete'
import { entregaMcpServerFor, entregaToolAutoAllowed } from './handoffTracking/entregaTools'
import { sessionDeadlineNotice } from './handoffTracking/handoffDeadlineHook'
import { activeScrumMaster } from './scrum/scrumRuntime'
import { noteScrumAgentText } from './scrum/scrumFeed'
import { activeScopesFor, writeScopeDenial, type ScopedTask } from './tasks/writeScopeGuard'
import { newPlanGateState, notePlanTool, notePlanTurn, planGateReminder } from './board/planGate'
import { newVisualGateState, noteVisualTurn, visualGateReminder } from './board/visualGate'
import { mergeConflictReminder, newMergeConflictState, noteMergeConflictTurn } from './git/mergeConflictHint'
import { runAsAdmin } from './adminRun/adminRun'
import { plataforma } from './platform'
import { buildSpecialistAgents } from './agents/specialists'
import { TASKS_HINT } from './agents/tasksHint'
import { AGENT_RULES_HINT } from './agents/agentRules'
import { autoCompactEnv, compactarEm, handoffSessionEnv, pluginsDesligados, toolSearchEnv } from './agents/sessionTuning'
import { StageCompaction, stageCompactCeiling } from './agents/stageCompaction'
import { applyPlanningSessionOptions, handoffAppendBlock, planGateApplies, sessionSkillDenial, sessionWriteScopes } from './planning/planningSession'
import { planningPreToolDecision, planningRequiresBashApproval, planningToolDenial, skillAbsentFromPlanning } from './planning/planningPolicy'
import { planningDataDir } from './planning/planningRoot'
import { readHandoffAutonomy, type HandoffAutonomy } from './planning/handoffAutonomy'
import { decidedAloneLine, decidedAloneMessage, decideHandoffQuestion } from './planning/handoffQuestionPolicy'
import { destructiveCommandReason } from './tasks/destructiveCommand'
import { configServidor2dev, lerPonte2dev, PONTE_2DEV_HINT, PREFIXO_2DEV, SERVIDOR_2DEV, type Ponte2dev } from './ponte2dev/ponteArquivo'
import { decidirPermissao2dev, MSG_SEM_PONTE, responderCartao2dev } from './ponte2dev/gate'
import { publishHandoffNotice } from './handoffTracking/handoffNotices'
import { attentionLines } from './handoffTracking/handoffAttention'
import {
  memoryService,
  readSecret,
  secretSink,
  secretVaultEnabled
} from './memory/memoryRuntime'
import {
  createMemoryCatalogSnapshot,
  memoryCatalogFilesystemVersion,
  memoryCatalogIndexLines,
  renderMemoryCatalogUpdate,
  buildDynamicMemoryContext,
  assembleMemories,
  type MemoryCatalogSnapshot
} from './memoryIndex'
import { selectMemoriesWithTypeSafe, type MemorySelection } from './typesafe'
import { askHaiku, chooseTurnMemories, HAIKU_MEMORY_MAX, HAIKU_MEMORY_MAX_CHARS, InjectedMemoryLedger, type MemoryQuery } from './memorySelectionHaiku'
import { memorySelectorUsesTypeSafe, subagentMemoryInput } from './memory/memorySelector'
import { selectMemoriesWithBuscaNova } from './memoria/orquestracao/escolhaNova'
import { Skillado } from './skillado/skillado'
import { reacaoDe, registrarDecisao } from './decisoes/registroDecisoes'
import { exemplosDoClaudeCode, exemplosDoRegistro, HistoricoSkills } from './skillado/historico'
import { embedderFor } from './memoryRanker'
import { publicarSkillado } from './skillado/eventos'
import { SKILLADO_MODELO } from './skillado/roteador'
import { retomarNaPastaDaConta } from './sessionResume'
import { ConversationDigest } from './memory/conversationDigest'
import { loadConversationSeed } from './memory/conversationSeed'
import { TYPESAFE_BLOCKING_TIMEOUT_MS } from './typesafe/pause'

/** Quanto o envio ainda espera a escolha de memórias depois das outras etapas (P36). A árvore decide
 *  em < 0,3 s; acima disso é a IA decidindo, e a mensagem sai sem esperar. */
export const ESPERA_MEMORIA_MS = 300
/** Quanto o envio espera o Skillado além das outras etapas de preparo; depois, a mensagem sai sem ele e a
 *  indicação vai pelo gancho nas próximas chamadas. Era 2,5 s: o modelo leva ~4 s, então toda mensagem
 *  pagava a espera inteira (relatório 01/12: envio 3,1 → 5,1 s) e o agente não abriu nenhuma indicada
 *  (0 de 5). Mesma folga da escolha de memórias. */
export const ESPERA_SKILLADO_MS = 300
/** O histórico de skills é um só para o app (os vetores saem uma vez, em segundo plano). */
let historicoSkills: HistoricoSkills | null = null
function historicoDoSkillado(): HistoricoSkills {
  historicoSkills ??= new HistoricoSkills(embedderFor({ model: 'Xenova/multilingual-e5-small' }), async () => {
    const local = join(getCacheInfo().localDir, 'skillado')
    return [
      ...(await exemplosDoClaudeCode(join(homedir(), '.claude', 'projects'), join(local, 'historico-claude-code.json'))),
      ...exemplosDoRegistro(join(local, 'registro.jsonl'))
    ]
  })
  return historicoSkills
}
/** Desligado só com AGENT_CODE_SKILLADO=0 (escape enquanto não há chave em Configurações). */
const skilladoLigado = (): boolean => process.env.AGENT_CODE_SKILLADO !== '0'
import { forgetUsedMemories, recordUsedMemories } from './memoria/memoriasUsadas'
import { homedir, hostname } from 'node:os'
import { readSessionTasks, watchSessionTasks } from './sessionTasks'
import { ensureNativeSkillRoot } from './skillManager'
import { SessionSkillCatalog, type SkillRuntimePaths } from './skills/sessionSkillCatalog'
import { SKILLS_MCP_SERVER } from './skills/skillTools'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_CONFIG,
  fastModeTransport,
  isAutoModel,
  isDeepSeekModel,
  isKimiModel,
  isOllamaModel,
  isOpenAIModel,
  modelSupportsVision,
  OLLAMA_BASE_URL,
  setKimiContextWindow
} from '../shared/ipc'
import { DEEPSEEK_MISSING_KEY_ERROR, DEEPSEEK_NO_CONFIG_DIR_ERROR, deepseekCostUsd, deepseekSessionEnv, pdfReadDenied } from './deepseek'
import { ensureCodexProxyRunning, FAST_MODE_TOKEN_SUFFIX } from './codexProxy'
import { KIMI_MISSING_KEY_ERROR, kimiApiKey } from './kimi/kimiAuth'
import { ensureKimiRouterRunning } from './kimi/kimiRouter'
import { addKimiAuxListener, KIMI_AUX_RESERVE_NOTICE, kimiSessionEnv, kimiWireModel } from './kimi/kimiSession'
import { kimiRouterCredential } from './kimi/kimiCredential'
import { withOrgInstructionsAppend } from './orgInstructions'
import { isCodexConnected } from './codexAuth'
import { describeImages, mergeUserTextWithVisualContext } from './visionRelay'
import { buildProjectOutline } from './projectOutline'
import { docsBudgetFor, MAX_DOCS_CONTEXT_BYTES } from './projectOutlineRender'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import type {
  AskQuestion,
  AgentInterruptResult,
  AgentMessageKind,
  ChatEvent,
  ImageAttachment,
  PermissionRequest,
  PermissionResponse,
  RateLimitStatus,
  StartAgentOptions,
  TokenUsage
} from '../shared/ipc'
import { claudeAccounts } from './accounts'
import { toEpochMs } from './accounts/usageMath'
import { sdkEffort } from '../shared/autoEffort'
import { compactFailedText, readCompactStatus } from '../shared/compacting'
import { buildInjectedMessage } from './injectNow'
import { imageContentBlocks } from '../shared/inlineMedia'
import { storageLifecycle } from './persistence/lifecycle'
import type { AgentInputQueueRepository, ContextHistoryRepository, ProjectConversationCount, TokenUsageRepository } from './persistence/types'
import { ContextCapture } from './contextSnapshot/capture'
import { ANDROID_HINT, ANDROID_SHORT_HINT, BROWSER_HINT, DOWNLOAD_HINT } from './browser/hints'
import { buildSecretsHintWithMask } from './contextSnapshot/secretsHint'
import type { ContextTurnChanged } from '../shared/contextSnapshot'

export const OPENAI_MAX_TURNS = 64
const USER_ANSWERED_PREFIX = 'The user answered your question(s):'

/** Projeto Android (ou Capacitor com android/) na pasta: as ferramentas nascem ligadas. */
function isAndroidProject(cwd: string | undefined): boolean {
  if (!cwd) return false
  return ['android', 'gradlew', 'build.gradle', 'build.gradle.kts', 'AndroidManifest.xml'].some((name) => existsSync(join(cwd, name)))
}

/** De onde a mensagem do usuário partiu: o próprio PC ou um celular pareado na
 *  ponte LAN (`remote/remoteServer.ts`). */
export type MessageOrigin = 'pc' | 'celular'

/** A mensagem é o comando `/compact`, com ou sem instruções depois dele. */
export function isCompactCommand(text: string): boolean {
  return /^\/compact(?:\s|$)/.test(text.trim())
}

/** Quanto o envio no modo Haiku espera a conversa gravada de uma sessão
 *  retomada entrar no resumo (seedConversationDigest) antes de escolher. */
export const CONVERSATION_SEED_WAIT_MS = 2_000

/**
 * Carimbo que abre TODA mensagem do usuário.
 *
 * Sem ele o modelo só tem a data que veio no system prompt — que é do INÍCIO da
 * sessão e envelhece enquanto a conversa segue (uma sessão que atravessa a
 * meia-noite passa o dia inteiro errando o "hoje"). E, com a ponte LAN, o mesmo
 * chat recebe mensagem do PC e do celular sem nada distinguir as duas.
 */
export function buildContextStamp(origin: MessageOrigin, now: Date = new Date(), machine: string = hostname()): string {
  const quando = now.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
  const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone
  const de = origin === 'celular' ? `do celular, pela ponte LAN do PC ${machine}` : `do PC ${machine}`
  return `[Contexto do sistema: mensagem enviada ${de} em ${quando} (${fuso}).]`
}

// Persistent, cross-conversation memory. The .md files live in the user's chosen
// cache folder (next to the SQLite db — see store.ts), so the PATH is per-user/per-machine,
// but THESE INSTRUCTIONS ship with the project, so every install behaves the same.
// Built per session because the folder path and the current index are dynamic.
function buildMemoryHint(memoriesDir: string): string {
  return `You have a PERSISTENT MEMORY for this user, kept as Markdown files in this folder:
${memoriesDir}

This folder is part of the user's cache folder (next to the app's database) and survives across
conversations. The memories are private to THIS user/machine — always use the ABSOLUTE path above
(your working directory is the user's project, NOT this folder). READING the folder is free
(Read/Glob/Grep). WRITING it directly is blocked: Write/Edit on these files is denied even with
"Permitir tudo" on, because the app keeps the files and MEMORY.md consistent from its own database.
To save, use the "memory_propose" tool (op create/update/retire); it writes the file AND the index.

SUBFOLDERS — the user may group memories in subfolders (e.g. "2D/"). The folder name IS context:
every memory listed under a folder section below is about that subject. When the current task is
about that subject, those memories apply; save new memories on that subject INTO the same folder
(path relative to the root above, e.g. "2D/<short-kebab-name>.md").

SAVING — when the user asks you to remember, save, note, or memorize something ("lembra disso",
"salva na memória", "anota", "memorize", "remember this", etc.):
- Call "memory_propose" with ONE fact per file: rel_path "<short-kebab-name>.md" (or
  "<subfolder>/<short-kebab-name>.md" when the fact belongs to an existing group), plus "title"
  and "hook" — those two become the MEMORY.md bullet, which the app regenerates for you.
- Before creating, check the index/"memory_list" for an existing memory on the same topic and use
  op "update" (with its "expected_revision") instead of creating a duplicate. Use op "retire" when
  a memory becomes wrong — never delete the file by hand.
- If the fact includes a credential (key, token, password), pass it in "secrets: [{name, value}]".
  The value goes to the app's encrypted vault and the note keeps only a "{{secret:<name>}}" marker.
- Do NOT save things already evident from the project's code, git history, or CLAUDE.md.

RECALLING — these files are your long-term knowledge about this user and their projects. The complete
catalog is loaded once when this conversation starts. On every actual provider request, Agent Code also
adds only bounded excerpts relevant to the active task (without the whole catalog and without vault values).
Before every user dispatch, Agent Code hashes the current Markdown contents. If anything changed, one
complete authoritative replacement is attached automatically; unchanged catalogs are never duplicated in
the conversation.`
}

/**
 * Ferramentas cujo efeito termina junto com a chamada, então não deixam dúvida
 * sobre reiniciar. Tudo fora desta lista conta como opaco ENQUANTO estiver em
 * voo (ver `restartOpaqueCalls`) — a diferença entre "não sei o que isso fez" e
 * "isso ainda está rodando".
 */
const VERIFIED_TOOLS = [
  'Read', 'Write', 'Edit', 'Glob', 'Grep', 'NotebookEdit',
  'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'mcp__app__app_restart', 'mcp__app__app_chamar_usuario'
]

/** Recusa do CronCreate na conversa: a agenda do usuário vai pelo MCP `avisos`. */
export const CRON_CREATE_DENIAL =
  'CronCreate não está disponível no Agent Code: a agenda some quando a sessão acaba e o usuário não a vê. ' +
  'Use mcp__avisos__aviso_monitor (checar algo periodicamente e avisar quando bater) ou ' +
  'mcp__avisos__aviso_lembrete (lembrete em horário fixo); essas aparecem na bolinha de tarefas da conversa.'

/**
 * Trabalho que segue vivo DEPOIS de a chamada retornar: o retorno não prova
 * nada, então a sessão fica permanentemente incerta. É o caso que justifica um
 * latch — e o único.
 */
function startsDetachedWork(toolName: string, input: unknown): boolean {
  if (toolName === 'CronCreate' || toolName === 'RemoteTrigger' || toolName === 'Workflow') return true
  // Bash/Agent com run_in_background devolvem na hora e continuam rodando.
  return (
    typeof input === 'object' &&
    input !== null &&
    (input as { run_in_background?: unknown }).run_in_background === true
  )
}

// Tools auto-approved without prompting the user.
const READ_ONLY = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'NotebookRead',
  'TodoWrite',
  'WebFetch',
  'WebSearch'
])

// Android interaction/inspection tools are auto-approved (like the browser tools).
// The heavy ones — android_setup (multi-GB download), android_build_apk and
// android_install_run — are intentionally NOT here, so they go through the prompt.
const ANDROID_AUTO = new Set([
  'mcp__android__android_open_preview',
  'mcp__android__android_list_devices',
  'mcp__android__android_list_device_models',
  'mcp__android__android_set_device',
  'mcp__android__android_screenshot',
  'mcp__android__android_tap',
  'mcp__android__android_swipe',
  'mcp__android__android_type',
  'mcp__android__android_key'
])

let counter = 0
const nextId = (): string => `e${Date.now().toString(36)}-${counter++}`

// A pending question/permission auto-resolves after this long without an answer:
// a question proceeds (the model is told nobody answered); a tool permission
// auto-denies (never auto-allow a tool the user never saw).
const PERMISSION_TIMEOUT_MS = 7 * 60_000

// Quanto o Stop espera o recibo da interrupção antes de desistir de esperar. O
// recibo é informação (quais mensagens sobreviveram), não a interrupção em si:
// se o CLI estiver ocupado demais para responder, segurar a resposta do Stop
// só faz a tela ficar parada em "trabalhando" sem ninguém saber por quê.
const INTERRUPT_ACK_TIMEOUT_MS = 5_000
/** Stop que deixou mensagem viva: quantas vezes insiste e o intervalo entre elas. */
const STOP_RETRY_MAX = 6
const STOP_RETRY_GAP_MS = 250

// Prazo do `sessionStore.load()` na retomada (o SDK baixa a sessão inteira numa
// consulta antes de subir o CLI). Sessão com screenshots em base64 passa de
// 100 MB e, num PostgreSQL remoto, levou de 35 s a 90 s só de rede: os 30 s
// anteriores derrubavam toda retomada dela. O teto é o da própria consulta no
// pool: vaga 8 s + SET da sessão 10 s + query_timeout 130 s (postgresTimeouts.ts).
const SESSION_STORE_LOAD_TIMEOUT_MS = 150_000

/** Os `user_message_uuid(s)` que o CLI carimba no 1º frame do turno e no `result`. */
function echoedTurnIds(message: unknown): string[] | null {
  const m = message as { user_message_uuid?: unknown; user_message_uuids?: unknown }
  const list = Array.isArray(m.user_message_uuids)
    ? m.user_message_uuids.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  if (list.length > 0) return list.slice(-64)
  return typeof m.user_message_uuid === 'string' && m.user_message_uuid ? [m.user_message_uuid] : null
}

/** Eventos de saída do turno: levam `turnIds` (contrato em shared/ipc.ts). */
const TURN_OUTPUT_KINDS: ReadonlySet<ChatEvent['kind']> = new Set(['assistant-text', 'thinking', 'tool-use', 'tool-result'])

/**
 * A identidade de turno (`turnIds`, contrato em shared/ipc.ts): o `messageUuid` com
 * que o renderer mandou a mensagem, como o CLI o devolve. Só o eco do CLI diz a qual
 * envio um `result` responde — "o último envio" erraria justo no Stop, em que o CLI
 * ainda fecha o turno parado quando o seguinte já foi empurrado. Sem eco, nada é
 * carimbado (o renderer decide como antes).
 */
class TurnTracker {
  /** O turno que o CLI está rodando (pelo 1º frame com eco); `null` fora dele. */
  private live: string[] | null = null
  /** Os ids do último `result` com eco. */
  private last: string[] | null = null
  /** Empurradas ao SDK e ainda sem `result` com eco, na ordem. */
  private open: string[] = []

  pushed(uuid: string): void {
    this.open = [...this.open, uuid].slice(-64)
  }

  /** Um frame do SDK. Devolve os ids quando o turno começa (ou junta mensagens). */
  frame(message: unknown): string[] | null {
    const ids = echoedTurnIds(message)
    if (!ids || (this.live && ids.every((id) => this.live!.includes(id)))) return null
    this.live = this.live ? [...this.live, ...ids.filter((id) => !this.live!.includes(id))] : ids
    return this.live
  }

  /** O `result` do turno principal: os ids do eco, e o turno acaba. */
  result(message: unknown): string[] | null {
    const ids = echoedTurnIds(message)
    this.live = null
    if (!ids) return null
    this.last = ids
    // O CLI consome em ordem: o que foi empurrado antes destas também acabou (ou o
    // Stop a descartou antes de o turno começar, sem `result` nenhum).
    const consumed = Math.max(...ids.map((id) => this.open.indexOf(id)))
    this.open = consumed >= 0 ? this.open.slice(consumed + 1) : this.open
    return ids
  }

  /** A query morreu: o que estava em aberto morre junto; sem nada, é o rabo do último turno. */
  died(): string[] | null {
    this.live = null
    return this.open.length > 0 ? [...this.open] : this.last
  }

  /** Os ids da saída corrente. */
  current(): string[] | null {
    return this.live
  }

  /** O turno em andamento sem encerrá-lo: o do eco ou, antes do 1º frame, o que
   *  foi empurrado e ainda não teve `result`. */
  inFlight(): string[] | null {
    return this.live ?? (this.open.length > 0 ? [...this.open] : null)
  }
}

/** Arquivos do diretório de configuração do CLI que precisam sobreviver ao
 *  desvio abaixo: são o que o usuário percebe se sumir. */
const CLI_CONFIG_CARRY_OVER = ['CLAUDE.md', 'settings.json']

/**
 * Diretório de configuração para o CLI nas sessões que **não** falam com a
 * Anthropic (GPT pelo proxy do Codex, Ollama).
 *
 * O CLI prefere a credencial guardada do login do claude.ai a qualquer
 * `ANTHROPIC_AUTH_TOKEN` que a gente passe. Com o `ANTHROPIC_BASE_URL`
 * apontando para outro backend, ele mandava o `sk-ant-…` do usuário para lá: o
 * proxy respondia 401, o CLI reentrava para sempre e o turno **nunca
 * terminava** — sem resposta, sem erro e sem fim. Apontar o CLI para um
 * diretório onde não existe credencial nenhuma é o que o faz usar o token que
 * a gente passou. (Limpar `ANTHROPIC_API_KEY` não bastava: o login por OAuth
 * não vem de variável de ambiente, vem do disco.)
 *
 * O diretório é semeado com o `CLAUDE.md` e o `settings.json` do usuário para
 * as instruções globais e as configurações continuarem valendo — some a
 * credencial, não o resto. Melhor esforço: nada aqui pode derrubar um turno.
 */
export function cliConfigDirWithoutStoredLogin(localDir: string): string | undefined {
  try {
    const source = process.env['CLAUDE_CONFIG_DIR']?.trim() || join(homedir(), '.claude')
    // Raiz local, não a pasta sincronizada: o CLI grava aqui transcrições,
    // plugins e telemetria a cada turno.
    const target = join(localDir, 'cli-config-sem-login')
    mkdirSync(target, { recursive: true })
    for (const name of CLI_CONFIG_CARRY_OVER) {
      const from = join(source, name)
      const to = join(target, name)
      if (!existsSync(from)) continue
      // Copia só quando muda: isto roda a cada sessão.
      const fresh = existsSync(to) && statSync(to).mtimeMs >= statSync(from).mtimeMs
      if (!fresh) copyFileSync(from, to)
    }
    return target
  } catch (error) {
    // Sem o desvio o turno falharia com 401 em silêncio, que é pior do que um
    // aviso no log — mas derrubar a sessão aqui seria pior ainda.
    console.warn('[cli-config] não consegui preparar o diretório sem credencial:', error)
    return undefined
  }
}

/** Runtime-only preparation shared by regular GPT sessions and the PO Luna
 * observer. Its result is never serialized: it keeps the local proxy secret,
 * OAuth handling and isolated CLI config on the GPT side of the boundary. */
export interface GptObserverRuntime {
  env: NodeJS.ProcessEnv
}

export async function prepareGptRuntime(
  model: string,
  fastMode = false,
  /** Receives the proxy failure detail. The PO observer ignores it; a normal
   * GPT session still shows the cause, as it did before this extraction. */
  onError?: (detail: string) => void
): Promise<GptObserverRuntime | null> {
  if (!isOpenAIModel(model) || !isCodexConnected()) return null
  const cacheInfo = getCacheInfo()
  await localLeftoversSettled()
  const foreignCliConfigDir = cliConfigDirWithoutStoredLogin(cacheInfo.localDir)
  // A foreign backend must never inherit the process-level Claude root: that
  // root can contain an OAuth/API credential the CLI gives precedence to.
  if (!foreignCliConfigDir) return null
  try {
    const { baseUrl, secret } = await ensureCodexProxyRunning((line) => console.log(`[codex-proxy] ${line}`))
    return {
      env: {
        ...process.env,
        ...(foreignCliConfigDir ? { CLAUDE_CONFIG_DIR: foreignCliConfigDir } : {}),
        ANTHROPIC_BASE_URL: baseUrl,
        ANTHROPIC_AUTH_TOKEN:
          fastMode && fastModeTransport(model) === 'codex-priority'
            ? `${secret}${FAST_MODE_TOKEN_SUFFIX}`
            : secret,
        ANTHROPIC_API_KEY: '',
        ANTHROPIC_DEFAULT_SONNET_MODEL: model,
        ANTHROPIC_DEFAULT_OPUS_MODEL: model,
        ANTHROPIC_DEFAULT_HAIKU_MODEL: model,
        // Sem ANTHROPIC_DEFAULT_FABLE_MODEL: com ele = modelo o CLI se apresenta como "Claude Fable 5".
        CLAUDE_CODE_SUBAGENT_MODEL: model
      }
    }
  } catch (error) {
    console.warn('[codex-proxy] não consegui preparar runtime GPT do observador:', error)
    onError?.(String(error))
    return null
  }
}

// `AskUserQuestion` is the tool the model uses to ask the user a multiple-choice
// question. The bundled CLI can't render it without a terminal, so we intercept it
// (see handlePermission) and surface the questions to our own UI. This pulls the
// questions out of the raw tool input into our typed shape (tolerant of bad data).
function parseAskQuestions(input: Record<string, unknown>): AskQuestion[] {
  const raw = (input as { questions?: unknown }).questions
  if (!Array.isArray(raw)) return []
  return raw.map((q) => {
    const o = (q ?? {}) as Record<string, unknown>
    const options = Array.isArray(o.options) ? o.options : []
    return {
      header: typeof o.header === 'string' ? o.header : '',
      question: typeof o.question === 'string' ? o.question : '',
      multiSelect: o.multiSelect === true,
      options: options.map((op) => {
        const x = (op ?? {}) as Record<string, unknown>
        return {
          label: typeof x.label === 'string' ? x.label : String(x.label ?? ''),
          description: typeof x.description === 'string' ? x.description : ''
        }
      })
    }
  })
}

type AssistantBlock = { type: string; text?: string; thinking?: string; id?: string; name?: string; input?: unknown }

/**
 * Which agent produced a message. `parentToolUseId === null` is the main agent;
 * anything else is the `Task` call that spawned the subagent, and works as the
 * track id in the agents panel. The SDK also labels subagent messages with their
 * type and task description — that's what makes a track readable ("Explore:
 * procurar onde o plano é montado") instead of `toolu_01ABC…`.
 */
interface TrackInfo {
  parentToolUseId: string | null
  subagentType?: string
  taskDescription?: string
}

const EMPTY_TRACK: TrackInfo = { parentToolUseId: null }

/** Tool names that open a subagent node in the token-usage tree — same set
 *  `agentTracks.ts` in the renderer uses for live delegation tracks. */
const SPAWN_TOOLS = new Set(['Task', 'Agent'])

/** Reconstructs what an assistant message "said" for the token-usage preview:
 *  text, thinking, and a compact rendering of each tool call. Not a byte-exact
 *  copy of the HTTP request (see docs/superpowers/specs/2026-09-19-arvore-consumo-tokens-design.md),
 *  truncated like every other stored preview in this file. */
function buildOutputPreview(blocks: AssistantBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'text' && block.text) {
      parts.push(block.text)
    } else if (block.type === 'thinking' && block.thinking) {
      parts.push(`[thinking] ${block.thinking}`)
    } else if (block.type === 'tool_use') {
      let inputStr = ''
      try {
        inputStr = JSON.stringify(block.input)
      } catch {
        inputStr = ''
      }
      parts.push(`[tool_use: ${block.name ?? 'tool'}] ${inputStr}`)
    }
  }
  return parts.join('\n').slice(0, 4000)
}

function trackOf(message: unknown, parentToolUseId: string | null): TrackInfo {
  if (!parentToolUseId) return EMPTY_TRACK
  const m = message as { subagent_type?: unknown; task_description?: unknown }
  return {
    parentToolUseId,
    ...(typeof m.subagent_type === 'string' && m.subagent_type ? { subagentType: m.subagent_type } : {}),
    ...(typeof m.task_description === 'string' && m.task_description ? { taskDescription: m.task_description } : {})
  }
}

export type { SkillRuntimePaths }

export interface AgentContinuationState {
  approvedTools: string[]
}

export class AgentSession {
  private input = new AsyncQueue<SDKUserMessage>()
  private q: ReturnType<typeof query> | null = null
  private readonly contextCapture: ContextCapture
  private pendingPermissions = new Map<
    string,
    {
      toolName: string
      input: Record<string, unknown>
      resolve: (r: PermissionResult) => void
      /** Auto-resolve timer (cleared if the user answers first; undefined while a
       *  minimized question waits with no deadline). */
      timer: ReturnType<typeof setTimeout> | undefined
      /** Destrutivo (comando, suporte remoto, cartão do 2Dev): o "sempre permitir" não o aprova;
       *  ligar "Permitir tudo" ao vivo só aprova o comando de shell destrutivo. */
      destructive?: boolean
    }
  >()
  private approvedTools = new Set<string>()
  /** "Allow all" — when true every tool is auto-approved without prompting. Toggleable at runtime. */
  private bypassAll = false
  /** O "Permitir tudo" do USUÁRIO (toggle global): libera também o comando destrutivo.
   *  O handoff "permitir tudo, exceto destrutivo" liga só o bypassAll. */
  private userBypass = false
  /** Conversa de handoff: a autonomia lida do card do plano na subida (null fora do handoff). */
  private readonly handoffAutonomy: HandoffAutonomy | null
  /** Set when the user manually canceled the previous turn. The SDK keeps the
   *  interrupted exchange in its in-memory context (no API to drop it), so the
   *  next message is prefixed with a note telling the model to disregard it. */
  private canceledPending = false
  /** O usuário parou a mensagem anterior ANTES de ela chegar ao modelo (takeSendStopped):
   *  a próxima leva um aviso que não manda ignorar a troca anterior, que valeu. */
  private canceledUnsent = false
  /** O Stop do usuário para subagentes e tarefas de fundo também (userStopFence.ts). */
  private readonly stopFence = new UserStopFence()
  /** Original task text for bounded memory retrieval across the model's tool
   * loop. The full docs context is re-read by SDK hooks for every request. */
  private activeMemoryQuery = ''
  /**
   * O último contexto vivo (docs + memória) entregue ao modelo neste turno.
   * O `additionalContext` de um hook fica na conversa — não some na chamada
   * seguinte — e o Claude Code ainda grava cada um grande em disco
   * (`tool-results/hook-*-additionalContext.txt`). Reenviar o mesmo bloco a cada
   * lote de ferramentas empilhava cópias idênticas: 6,6 GB numa conversa.
   * `null` = nada entregue ainda (início de turno, depois de compactar).
   */
  private lastLiveContext: string | null = null
  /** Chave dos docs que o gancho já entregou nesta conversa (docsParaEntrega). */
  private lastDocsKey: string | null = null
  /**
   * A decisão do TypeSafe sobre quais memórias vão neste turno, memoizada.
   *
   * `buildLiveRequestContext` roda a cada request do provedor — várias vezes
   * dentro do loop de ferramentas de UMA mensagem. A escolha é da mensagem, não
   * do request: a promessa é criada uma vez, junto de `activeMemoryQuery`, e
   * todos os requests do turno esperam a mesma. `null` enquanto nenhuma
   * mensagem do usuário abriu um turno.
   */
  private activeMemorySelection: Promise<MemorySelection | null> | null = null
  /**
   * Escolha de memórias que chegou DEPOIS do envio (P36): o gancho de cada chamada lê o valor sem
   * esperar — '' enquanto a escolha não termina, o bloco quando ela chega. null = turno normal.
   */
  private memoriaAtrasada: { valor: MemorySelection } | null = null
  /** Indicação do Skillado que chegou depois de a mensagem sair: vai pelo gancho nas próximas chamadas. */
  private skilladoTardio = ''
  /** Registro de decisões: o turno anterior (a reação a ele vem na mensagem seguinte) e as ferramentas do turno. */
  private ultimoTurnoId: string | null = null
  private ferramentasNoTurno = 0
  /** Ordinal da decisão de memória. Uma decisão que demora não pode sobrescrever
   *  o registro de uma mensagem posterior que já decidiu. */
  private memorySelectionTurn = 0
  /** De onde veio a última mensagem: o carimbo da escolha de memória do subagente. */
  private lastMessageOrigin: MessageOrigin = 'pc'
  /** Memórias já postas na mensagem nesta conversa (relPath → hash): a mesma,
   *  igual, não vai de novo. Zera ao compactar e ao descartar a sessão. */
  private readonly injectedMemories = new InjectedMemoryLedger()
  /** A conversa (usuário + texto do assistente principal) que o Haiku vê ao
   *  escolher memórias do turno e dos subagentes. Começa vazia a cada sessão. */
  private readonly conversationDigest = new ConversationDigest()
  /** Retomada: a carga da conversa gravada para o resumo (conversationSeed.ts),
   *  disparada uma vez no start. Nunca rejeita. null = não há o que semear. */
  private conversationSeed: Promise<void> | null = null
  private liveId: string | null = null
  private liveText = ''
  /** De qual envio é cada saída e cada terminal (`turnIds`). */
  private readonly turns = new TurnTracker()
  /** O iterador do SDK lançou: nada mais lê `input` (ver `enqueueInput`). */
  private queryDied = false
  /** Código que o agente principal está escrevendo (Edit/Write…), lido dos
   *  `input_json_delta` para o monitor do escritório. Efêmero: ver toolInputStream.ts. */
  private readonly toolInput = new ToolInputStreams((e) => this.emit(e))
  /** Raciocínio do principal ao vivo (`thinking_delta`), com o id que o bloco
   *  completo reusa em `handleAssistant`. Ver thinkingStream.ts. */
  private readonly thinking = new ThinkingStreams((e) => this.emit({ kind: 'thinking', ...e, final: false }), nextId)
  /** Text lookup for UUIDs returned by the SDK interrupt receipt. Bounded so a
   *  long-lived session cannot retain every prompt forever. */
  private submittedMessages = new Map<string, string>()
  /** Context-window size of the most recent model request (last `assistant`
   *  message's input usage) — the true "context used", not the per-turn sum. */
  private lastContextTokens = 0
  /** Handoff: a compactação automática espera a etapa fechar (stageCompaction.ts). Null nas outras conversas. */
  private readonly stageCompaction: StageCompaction | null
  /** O modelo com que a sessão subiu (evento `system` init) — o que vale para
   *  uma resposta sem `model`. Nunca o sentinela do Automático. */
  private sessionModel = ''
  /** uuid de cada resposta do agente → as bolhas de texto dela, para a recusa
   *  do modelo reescrevê-las (refusalFallback.ts). */
  private readonly refusalBubbles = new RefusalBubbleIndex()
  /** Root `node_id` of the CURRENT turn — the token-usage tree's root node for
   *  the main agent. Lazily created (see `getTurnId`) and replaced on every
   *  new user turn (`beginTurn`). */
  private currentTurnId: string | null = null
  /** `nodeId -> parentNodeId` for the token-usage tree, populated when a
   *  `Task`/`Agent` tool-use is observed. Cleared every turn: a subagent's
   *  tool-use id never repeats across turns, so nothing is lost by starting
   *  fresh. */
  private readonly llmNodeParents = new Map<string, string | null>()
  /** Per-node call counter for `llm_calls.seq` — a subagent exchanges several
   *  messages with the model over its lifetime. */
  private readonly llmNodeSeq = new Map<string, number>()
  /** Latest reconstructed input (user text / tool result) seen for a node,
   *  consumed by the NEXT assistant message on that same node. */
  private readonly llmNodeInputPreview = new Map<string, string>()
  /** Calls emitted during the current turn, retained for terminal usage reconciliation. */
  private readonly turnLlmCalls = new Map<string, { nodeId: string; seq: number; model: string; tokens: TokenUsage; persistentId?: string }>()
  /** message.id já gravados no turno: os blocos seguintes da mesma resposta não somam de novo. */
  private readonly turnLlmMessageIds = new Set<string>()
  /** Version of the complete persistent-memory catalog already loaded into this session. */
  private memoryCatalogVersion = ''
  /** Content signature checked before materializing a replacement catalog. */
  private memoryFilesystemVersion = ''
  /** Linhas do índice MEMORY.md que a conversa já recebeu: base da atualização só com a diferença. */
  private memoryCatalogLines: string[] = []
  /** Skills desta sessão: kit no cache, catálogo, registro nativo e níveis. */
  private readonly skills: SessionSkillCatalog
  /** Escolhe as skills de cada mensagem (skillado/skillado.ts). */
  private readonly skillado: Skillado
  private timing: SessionTiming | null = null
  /** Servidores MCP com que a sessão subiu: o setMcpServers do rea os repete (os internos não podem cair). */
  private mcpServersAtStart: Record<string, McpServerConfig> = {}
  private reaEnabled = false
  /** Servidores ligados depois da subida (rea, android): toda troca repete todos. */
  private lateServers: Record<string, McpServerConfig> = {}
  /** AskUserQuestion respondidas pelo usuário: o SDK marca o tool_result como erro. */
  private answeredQuestionIds = new Set<string>()
  /** Signature of the last projects-on-this-machine list delivered to the
   *  model. Recomputed before every user dispatch; unchanged since last turn
   *  means nothing is re-sent (same "only when it changes" rule as memory/skills). */
  private projectsCatalogVersion = ''
  /** A última lista de assuntos das outras conversas entregue ao modelo. */
  private crossTopicsVersion = ''
  /** [HISTORICO_RECENTE] já foi (ou não precisava ir) nesta sessão: só na primeira mensagem. */
  private recentHistorySent = false
  /** Per-session cancellation scope for Windows UI actions. */
  private windowsControlScope = windowsControl.createScope()
  /** Suporte remoto: põe e tira os servidores `suporte`/`remoto` desta sessão (sessaoMcp.ts). */
  private suporteLigacao: LigacaoSuporte | null = null
  /** Stops the task-folder watcher of the CURRENT sdk session (a resume/restart
   *  can hand us a different session id, and then we re-point the watcher). */
  private stopTaskWatch: (() => void) | null = null
  private stopKimiAuxWatch: (() => void) | null = null
  private kimiAuxWarned = false
  /** Id da sessão do CLI (system/init): casa o aviso de reserva do roteador do Kimi. */
  private cliSessionId = ''
  private watchedSessionId: string | null = null
  /** Effective CLI root of this SDK process. GPT points it at the isolated
   * config so task-list snapshots never leak to the default Claude root. */
  private sessionTasksRoot: string | undefined
  private disposed = false
  /** 2Dev aberto quando a sessão subiu (ponte2dev/): servidor `2dev` e destino do gate. */
  private ponte2dev: Ponte2dev | null = null
  private inputDrain: Promise<void> = Promise.resolve()
  private currentInputId: number | null = null
  private lastFastModeNotice: string | null = null
  private turnActive = false
  /** O lembrete de registrar trabalho em segundo plano já saiu neste turno (no máximo 1x). */
  private fundoLembrado = false
  private idleWaiters = new Set<() => void>()
  private mirrorFailed = false
  /** `system/task_*` → evento `agent-task` (subagente em segundo plano; ver agentTasks.ts). */
  private readonly agentTasks = new AgentTaskTranslator()
  /** Reparo automático do espelho após `mirror_error` (ver mirrorRepair.ts). */
  private mirrorRepair: MirrorRepair | null = null
  private mirrorRepairSessionId: string | null = null
  private quotaRejected = false
  /** Roda no login Claude da máquina (sem GPT/Ollama/conta extra): só aí um
   *  erro de autenticação marca a sessão expirada (authExpiry.ts). */
  private machineClaudeLogin = false
  /** Este turno teve `authentication_failed` na thread principal. */
  private authFailedTurn = false
  /** Esta sessão roda com um login do Claude (conta da máquina ou conta extra). */
  private claudeAuthRoute = false
  private providerContinuation = false
  private handoffReady: Promise<void> = Promise.resolve()
  /** Fins de turno vistos: só o mais recente libera o `restartPersisting`. */
  private turnEnds = 0
  /**
   * Mensagem já entregue ao SDK antes do `init` dele chegar: o turno existe, mas
   * `turnActive` ainda não o cobre (fila durável drenada no start). Uma sessão só
   * aberta, sem mensagem, NÃO conta — o CLI só emite `init` no primeiro turno, e
   * ela segurava o reinício, a troca de banco e a atualização agendada para sempre.
   */
  private restartInitializing = false
  private sdkInitSeen = false
  /** O processo do CLI cujo `init` já zerou a lista de tarefas em segundo plano. */
  private backgroundResetFor: unknown = Symbol('nenhum init ainda')
  private restartPersisting = false
  private restartBackground: number | null = null
  private restartUncertain = false
  /** Bash/Agent em segundo plano em voo (do PreToolUse ao retorno). */
  private readonly restartDetachedCalls = new Set<string>()
  /** Um deles retornou e o SDK ainda não mandou a lista de tarefas em background depois disso. */
  private restartDetachedPending = false
  /**
   * Chamadas de ferramenta EM VOO cujo efeito não é verificável (shell, MCP de
   * terceiro, subagente). Entram no PreToolUse e saem quando a ferramenta
   * retorna — retornar É a prova de que terminou.
   *
   * Antes isto era um booleano que, uma vez ligado, nunca desligava: a primeira
   * chamada de Bash de qualquer conversa bloqueava o reinício pelo resto da vida
   * do processo (e `dispose` mantém o registro quando há incerteza, então nem
   * fechar a conversa liberava). O recurso de reinício ficava inalcançável.
   */
  private readonly restartOpaqueCalls = new Set<string>()
  private restartRegistration: ReturnType<NonNullable<typeof appRestart>['register']> | undefined
  /** Ids das chamadas do app_chamar_usuario em voo (o handler do MCP não os recebe). */
  private readonly callIds = new CallIds()
  /** Cartão de sugestão de Planejamento: um por pedido, e nada roda depois dele até a resposta. */
  private readonly planSuggest = new PlanSuggestGate()
  /** Mesma ferramenta + mesma entrada 8x seguidas, por agente → aviso de laço (lacoFerramenta.ts). */
  private readonly laco = new LacoFerramenta()
  /** O cartão no chat de cada AskUserQuestion pendente (questionCards.ts). */
  private readonly questionCards = new QuestionCards((e) => this.emit(e))
  private fundoAutoInst: FundoAutomatico | null = null
  /** Tarefa que o CLI põe em segundo plano entra sozinha no vigia (fundo/tarefaSdk.ts). */
  private get fundoAuto(): FundoAutomatico {
    return (this.fundoAutoInst ??= new FundoAutomatico({ store: fundoStore, convId: this.opts.convId, cwd: this.opts.cwd }))
  }

  /**
   * Detecção de travamento. "Ocupado" sozinho é otimista: liga ao enviar e só
   * desliga no `result`/`error`, então uma sessão travada e uma trabalhando são
   * indistinguíveis na tela — e é justamente com muitos agentes ao mesmo tempo
   * que isso acontece.
   *
   * `toolsInFlight` é PARALELO a `restartOpaqueCalls` e não se confunde com ele:
   * aquele rastreia só ferramenta não verificável (é sobre reiniciar com
   * segurança), este rastreia QUALQUER ferramenta (é sobre quanto tempo de
   * silêncio é normal — um build legítimo fica minutos sem emitir nada).
   */
  private lastActivityAt = Date.now()
  private readonly toolsInFlight = new Set<string>()
  private stalled = false
  /** O CLI está compactando (evento `compacting` aceso na tela)? */
  private compacting = false
  /** Nova tentativa da API agendada pelo CLI no turno (evento `api-retry` aceso). */
  private apiRetry: ApiRetryState | null = null
  /** Turno encerrado por travamento definitivo: os ids dele (rabo a engolir). */
  private stallAborted: { turnIds: string[] } | null = null
  private stallTimer: ReturnType<typeof setInterval> | undefined

  /**
   * O turno começou. Precisa ser chamado em TODO ponto que liga `turnActive`,
   * não só no hook `UserPromptSubmit`: o hook só dispara quando o CLI de fato
   * processa o prompt, e o caso mais grave de travamento é justamente o
   * processo que nunca chega lá. Ligando o watchdog só no hook, ele perderia
   * exatamente o silêncio que existe para detectar.
   */
  /**
   * Tarefas que esta sessão reivindicou e ainda não largou, com o `write_scope`
   * delas. Alimentado pelos ganchos do servidor MCP `tasks`; lido no gate de
   * permissão para recusar Write/Edit fora do escopo — fora do LLM e antes do
   * "Permitir tudo". Vazio = comportamento de sempre.
   */
  private readonly scopedTasks = new Map<string, ScopedTask>()

  /**
   * Quem chamou o último `task_claim`: o gate vê o `agentID` do SDK
   * (`undefined` = agente principal) e o servidor MCP, não. Guardado aqui entre
   * a autorização e a execução da ferramenta, que são consecutivas, para o
   * escopo saber a quem pertence.
   */
  private claimingAgent: string | null = null

  /**
   * Escopos que valem para este agente agora. Filtra os expirados (subagente
   * que morreu sem transicionar deixaria a sessão restrita para sempre) e os
   * de OUTRO subagente (um executor em `src/tasks/**` não pode impedir o
   * supervisor de escrever enquanto delega).
   */
  activeScopedTasks(agentId: string | null = null): ScopedTask[] {
    return activeScopesFor(this.scopedTasks.values(), agentId)
  }

  /** Turno vivo nesta sessão (o monitor de trabalho em segundo plano não acorda no meio dele). */
  isTurnActive(): boolean {
    return this.turnActive
  }

  /** Lembrete de registrar trabalho em segundo plano: só agente principal, fora do
   *  Agent Manager, no máximo uma vez por turno (fundo/lembrete.ts decide o texto). */
  private fundoReminderFor(toolName: string, toolInput: unknown, agentId: string | null | undefined): string | null {
    if (agentId || this.opts.planning || this.fundoLembrado || !fundoStore()) return null
    const texto = lembreteFundo(toolName, toolInput)
    if (texto) this.fundoLembrado = true
    return texto
  }

  private beginTurn(): void {
    this.turnActive = true
    this.fundoLembrado = false
    if (!this.disposed) presenceUpdate(this, this.opts.convId, this.opts.cwd, { working: true })
    // Turno novo: a sugestão do anterior não vale mais (o chip some no PC e no celular).
    this.emit({ kind: 'prompt-suggestion', text: null })
    // A new turn is a new root node for the token-usage tree: fresh turnId,
    // fresh delegation map (a subagent's tool-use id from a past turn will
    // never come back, so nothing is lost by dropping it here).
    this.currentTurnId = randomUUID()
    this.llmNodeParents.clear()
    this.llmNodeSeq.clear()
    this.llmNodeInputPreview.clear()
    this.turnLlmCalls.clear()
    this.turnLlmMessageIds.clear()
    notePlanTurn(this.planGate)
    noteVisualTurn(this.visualGate)
    noteMergeConflictTurn(this.mergeConflict)
    this.markActivity()
    this.startStallWatch()
  }

  /** Root `node_id` of the current turn — lazily created so code paths that
   *  observe SDK messages without going through `beginTurn` first (tests
   *  driving `handleMessage` directly) still get a stable id for the turn. */
  private getTurnId(): string {
    if (!this.currentTurnId) this.currentTurnId = randomUUID()
    return this.currentTurnId
  }

  /** Estado do lembrete do plano, por sessão. `declared` atravessa turnos de
   *  propósito — ver `notePlanTurn`. */
  private readonly planGate = newPlanGateState()
  /** Lembrete de conferir a tela (board/visualGate), por turno. */
  private readonly visualGate = newVisualGateState()
  /** Lembrete de juntar os dois lados num conflito do git (git/mergeConflictHint), por turno. */
  private readonly mergeConflict = newMergeConflictState()

  /** O lembrete do plano (board/planGate) para anexar ao resultado de uma escrita.
   *  Desligado no Agent Manager, que planeja e só escreve no _sandbox. */
  private planReminderFor(toolName: string, agentId: string | null | undefined): string | null {
    if (!planGateApplies(this.opts)) return null
    return planGateReminder(this.planGate, toolName, {
      // Grupo aninhado ausente (config antiga/parcial vinda do banco) cai no padrão.
      enabled: loadConfig().board?.requirePlan ?? DEFAULT_CONFIG.board.requirePlan,
      // `Boolean`: o SDK pode devolver `null` para a thread principal.
      isSubagent: Boolean(agentId),
      inTurn: this.turnActive
    })
  }

  /** Conversa de handoff (`opts.handoff`): o primeiro turno já terminou (result
   *  ou erro)? Até lá as skills de replanejamento são recusadas no gate.
   *  Sessão retomada (`opts.resume`) já passou do 1º turno — ver o construtor. */
  private handoffFirstTurnDone = false

  /** Qualquer sinal de vida do turno: mensagem do SDK ou ferramenta mudando de
   *  estado. Sai do travado na hora, sem esperar o próximo tique. */
  private markActivity(): void {
    this.lastActivityAt = Date.now()
    if (this.stalled) {
      this.stalled = false
      this.emit({ kind: 'stall-status', stalled: false, since: this.lastActivityAt })
    }
  }

  private checkStall(): void {
    // Fora de um turno o silêncio é o estado normal, não uma falha.
    if (!this.turnActive || this.disposed) return
    const now = Date.now()
    // Esperando o usuário (permissão/pergunta) ou a nova tentativa da API: nem
    // aviso nem abort. A espera pelo usuário também não conta como silêncio do
    // CLI — respondida, a contagem recomeça dali, e não acusa "sem resposta" na hora.
    const suppressed = stallSuppressed({ pendingPermissions: this.pendingPermissions.size, retryAt: this.apiRetry?.retryAt, now })
    if (suppressed && this.pendingPermissions.size > 0) this.lastActivityAt = now
    // Batimento do turno: a tela sabe que o main está vivo mesmo sem saída do
    // CLI (também durante permissão/retry — só não fora do turno nem descartado).
    const thinkingSince = this.thinking.openSince()
    this.emit({ kind: 'heartbeat', lastActivityAt: this.lastActivityAt, thinkingSince })
    if (suppressed) {
      if (this.stalled) {
        this.stalled = false
        this.emit({ kind: 'stall-status', stalled: false, since: now })
      }
      return
    }
    const toolInFlight = this.toolsInFlight.size > 0
    // Bloco thinking aberto conta como trabalho longo (limiares de ferramenta):
    // com display summarized os deltas só chegam no fim — ver STALL_THRESHOLD_TOOL_MS.
    const verdict = stallVerdict(now, this.lastActivityAt, toolInFlight || thinkingSince !== null)
    if (verdict === 'abort') {
      this.abortStalledTurn(toolInFlight)
      return
    }
    if (verdict === 'ok' || this.stalled) return
    this.stalled = true
    this.emit({ kind: 'stall-status', stalled: true, since: this.lastActivityAt })
    logSession('stall-warn', { convId: this.opts.convId, toolInFlight, idleMs: now - this.lastActivityAt })
  }

  /**
   * Travamento definitivo (segundo limiar de stallWatch.ts): o turno é encerrado
   * em vez de deixar a tela "trabalhando" para sempre. Pede a interrupção ao CLI
   * sem as marcas do Stop do usuário (`canceledPending`, loop desligado): a
   * retomada continua a tarefa, não a descarta. Um único terminal: o `result`
   * tardio do turno abortado (e o fim do stream depois dele) é engolido. A sessão
   * passa a morta (`isAlive` falso): um CLI travado de verdade segue vivo, e a
   * retomada tem de subir num processo novo (resume), nunca voltar para ele.
   */
  private abortStalledTurn(toolInFlight: boolean): void {
    const idleMs = Date.now() - this.lastActivityAt
    const q = this.q
    this.windowsControlScope.cancel()
    if (q) void (async () => q.interrupt())().catch(() => undefined)
    const turnIds = this.turns.inFlight()
    this.stallAborted = { turnIds: turnIds ?? [] }
    this.queryDied = true
    this.emit({
      kind: 'error',
      id: nextId(),
      text: stallAbortText(idleMs),
      incomplete: true,
      retryable: true,
      ...(turnIds ? { turnIds } : {})
    })
    logSession('stall-abort', { convId: this.opts.convId, toolInFlight, idleMs, ...(turnIds ? { turnIds } : {}) })
    this.markTurnIdle()
  }

  /** `result` tardio do turno abortado por travamento (eco dentro dos ids dele,
   *  ou sem eco com nenhum turno aberto)? Esse não é terminal novo. */
  private isStallAbortTail(message: unknown): boolean {
    const aborted = this.stallAborted
    if (!aborted) return false
    const ids = echoedTurnIds(message)
    return ids ? ids.every((id) => aborted.turnIds.includes(id)) : !this.turnActive
  }

  private startStallWatch(): void {
    if (this.stallTimer) return
    // `unref` para o intervalo nunca segurar o processo vivo no encerramento.
    this.stallTimer = setInterval(() => this.checkStall(), STALL_POLL_MS)
    this.stallTimer.unref?.()
  }

  private stopStallWatch(): void {
    if (this.stallTimer) clearInterval(this.stallTimer)
    this.stallTimer = undefined
    // O turno acabou: se a tela estava mostrando "sem resposta", desfaz — senão
    // o aviso ficaria colado depois de a resposta chegar.
    if (this.stalled) {
      this.stalled = false
      this.emit({ kind: 'stall-status', stalled: false, since: Date.now() })
    }
  }

  /** Acende/apaga a linha "Compactando a conversa…". Só emite na troca: o fim
   *  chega por vários caminhos (status nulo, boundary, fim/erro do turno). */
  private setCompacting(active: boolean): void {
    if (this.compacting === active) return
    this.compacting = active
    this.emit({ kind: 'compacting', active, since: Date.now() })
  }

  /** Nova tentativa da API agendada (cada uma traz contagem e prazo novos) ou o
   *  fim da espera (`null`). O fim só emite se havia espera acesa: ele chega por
   *  vários caminhos (resposta, `result`, erro, fim do turno). */
  private setApiRetry(state: ApiRetryState | null): void {
    if (!state && !this.apiRetry) return
    this.apiRetry = state
    this.emit(state ? { kind: 'api-retry', active: true, ...state } : { kind: 'api-retry', active: false })
  }

  /** Aviso do CLI (negação sem perguntar, linha do loop, notificação) como linha
   *  `status`. Só com o turno aberto: fora dele um `status` religaria o "ocupado"
   *  da tela e do celular (conta como atividade) sem `result` para desligá-lo. */
  private emitCliNotice(message: unknown): void {
    const text = cliNoticeText(message)
    if (!text) return
    if (this.turnActive) this.emit({ kind: 'status', id: nextId(), text })
    else console.log(`[cli-notice] fora do turno, conv=${this.opts.convId}: ${text}`)
  }

  /** Recusa com troca de modelo (refusalFallback.ts): no escopo da sessão, ela
   *  passa a responder no fallback; a tela reescreve o que foi recusado. */
  private applyRefusalFallback(message: unknown): void {
    const refusal = refusalFallbackFrom(message)
    if (!refusal) return
    if (refusal.scope === 'session') this.sessionModel = refusal.fallbackModel
    logSession('model-refusal', { convId: this.opts.convId, model: refusal.originalModel, fallbackModel: refusal.fallbackModel })
    // Fora do turno a bolha e a linha religariam o "ocupado" (PC e celular).
    if (!this.turnActive) {
      console.log(`[recusa] fora do turno, conv=${this.opts.convId}: ${refusal.originalModel} → ${refusal.fallbackModel}`)
      return
    }
    const events = refusalFallbackEvents(refusal, {
      bubblesOf: (uuid) => this.refusalBubbles.take(uuid),
      effort: this.opts.effort,
      fastMode: this.opts.fastMode === true,
      newId: nextId
    })
    for (const event of events) this.emit(event)
  }

  /** O comando em segundo plano retornou: a trava passa a esperar a próxima lista de tarefas do SDK. */
  private detachedReturned(toolUseId: string): void {
    if (this.restartDetachedCalls.delete(toolUseId)) this.restartDetachedPending = true
  }

  restartActivity(): RestartActivity {
    return {
      busy: this.restartInitializing || this.restartPersisting || this.turnActive || this.pendingPermissions.size > 0,
      unsafe: this.restartUncertain || this.restartDetachedPending || this.restartOpaqueCalls.size > 0
        ? 'Trabalho autônomo sem prova de término.'
        : this.restartBackground === null ? 'Estado de background desconhecido.'
        : this.restartBackground > 0 ? 'Tarefas em background ativas.'
        : this.mirrorFailed ? 'Persistência não verificada.' : undefined,
      autonomousCallOpen: this.restartOpaqueCalls.size > 0,
      // O que a troca de banco olha (appRestart.workStatus): o real, sem o latch de incerteza.
      backgroundTasks: this.restartBackground,
      persistenceUnverified: this.mirrorFailed,
      // O que segura o PC acordado depois do turno: só com a sessão aberta e o SDK
      // vivo. Uma conversa fechada com tarefa em background fica registrada (latch
      // do reinício) e, sem esse corte, deixaria a máquina acordada para sempre.
      workingOutsideTurn: !this.disposed && !this.queryDied && this.hasBackgroundWork()
    }
  }

  constructor(
    private readonly opts: StartAgentOptions,
    private readonly browser: BrowserController,
    /** Saída de eventos para o main. Use `emit`: ele carimba a identidade do turno. */
    private readonly sink: (e: ChatEvent) => void,
    private readonly askPermission: (req: PermissionRequest) => void,
    /** Called when a pending permission/question timed out and was auto-resolved,
     *  so the renderer can close the matching modal. */
    private readonly onPermissionExpire: (id: string) => void,
    private readonly sessionStore?: SessionStore,
    private readonly onTurnDurable?: (sessionId: string, mirrorFailed: boolean) => Promise<void>,
    skillRuntime?: SkillRuntimePaths,
    /** Called after the SDK has emitted the terminal result for a turn. */
    private readonly onTurnComplete?: () => void | Promise<void>,
    /** Persists `llm_calls` for the token-usage tree (see
     *  docs/superpowers/specs/2026-09-19-arvore-consumo-tokens-design.md).
     *  Optional: a session with none simply skips persistence but still emits
     *  the live `llm-call` ChatEvent. */
    private readonly tokenUsageRepository?: TokenUsageRepository,
    /** Durable FIFO for messages submitted while the SDK is busy or restarting. */
    private readonly inputQueueRepository?: AgentInputQueueRepository,
    /** Reparo do espelho: reenvia o transcript local ao store e roda a MESMA
     *  verificação do `onTurnDurable`. `configDir` = CLAUDE_CONFIG_DIR do CLI da
     *  sessão (`undefined` = o do app). Sem ele, `mirror_error` bloqueia como antes. */
    private readonly repairMirror?: (sessionId: string, configDir: string | undefined) => Promise<void>,
    contextHistoryRepository?: ContextHistoryRepository,
    onContextChanged?: (event: ContextTurnChanged) => void
  ) {
    this.contextCapture = new ContextCapture({
      convId: opts.convId, pc: hostname(), model: opts.model ?? '',
      provider: isOpenAIModel(opts.model) ? 'gpt' : isOllamaModel(opts.model) ? 'ollama'
        : isDeepSeekModel(opts.model) ? 'deepseek' : isKimiModel(opts.model) ? 'kimi' : 'claude'
    }, contextHistoryRepository, onContextChanged, () => this.disposed ? null : this.q)
    this.skills = new SessionSkillCatalog(opts.cwd, skillRuntime, () => this.q)
    this.skillado = new Skillado({
      convId: opts.convId,
      cwd: opts.cwd,
      // No Manager, sem as skills de recursos que ele não tem (suporte remoto).
      skills: () => (opts.planning ? this.skills.descobertas().filter((s) => !skillAbsentFromPlanning(s.name)) : this.skills.descobertas()),
      perguntar: (sistema, pedido, uso) => {
        const abort = new AbortController()
        const teto = setTimeout(() => abort.abort(), 20_000)
        return askHaiku(pedido, query as unknown as MemoryQuery, abort, claudeAccounts.envFor(this.opts.claudeAccountId), SKILLADO_MODELO, sistema, uso).finally(() => clearTimeout(teto))
      },
      historico: historicoDoSkillado(),
      aoEvento: publicarSkillado,
      registrar: (linha) => {
        try {
          const dir = join(getCacheInfo().localDir, 'skillado')
          mkdirSync(dir, { recursive: true })
          appendFileSync(join(dir, 'registro.jsonl'), `${JSON.stringify(linha)}\n`)
        } catch {
          // registro é só para medir
        }
      }
    })
    // Native class fields run before constructor parameter properties are assigned.
    this.restartRegistration = appRestart?.register(opts.convId, () => this.restartActivity())
    // Um handoff retomado (app reiniciado, conversa reaberta) já teve o 1º turno.
    this.handoffFirstTurnDone = Boolean(opts.resume)
    // Uma vez, na subida (inclusive na retomada): mudar o card depois só vale
    // na próxima conversa. Nunca lança — ausente/ilegível = padrão autônomo.
    this.handoffAutonomy = opts.handoff && !opts.planning ? readHandoffAutonomy(opts.cwd, opts.handoff.slug) : null
    this.stageCompaction = opts.handoff && !opts.planning ? new StageCompaction() : null
  }

  /** Todo evento sai por aqui. A saída do turno leva os `turnIds` dele (quando o CLI
   *  os devolveu); terminais trazem os seus de quem os emite. */
  private emit(e: ChatEvent): void {
    const ids = TURN_OUTPUT_KINDS.has(e.kind) && !('turnIds' in e && e.turnIds) ? this.turns.current() : null
    this.sink(ids ? ({ ...e, turnIds: ids } as ChatEvent) : e)
  }

  /** Sessão retomada: o resumo que o Haiku vê começa com a conversa já gravada,
   *  e não vazio. Uma vez por sessão, sem segurar o start nem o envio. */
  private seedConversationDigest(): void {
    const sessionId = this.opts.resume
    if (!sessionId || this.conversationSeed) return
    this.conversationSeed = Promise.resolve()
      .then(() => loadConversationSeed({
        sessionId,
        cwd: this.opts.cwd,
        sessionStore: this.sessionStore,
        memoriesDir: getCacheInfo().memoriesDir,
        configDir: claudeAccounts.envFor(this.opts.claudeAccountId)?.CLAUDE_CONFIG_DIR
      }))
      .then((entries) => {
        if (!this.disposed) this.conversationDigest.prepend(entries)
      })
      .catch(() => undefined)
  }

  /** O envio no modo Haiku espera a semeadura, mas só até um teto curto: uma
   *  carga lenta (store remoto) não atrasa a mensagem — o Haiku escolhe com o
   *  resumo que houver. */
  private async awaitConversationSeed(): Promise<void> {
    const seed = this.conversationSeed
    if (!seed) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const ceiling = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, CONVERSATION_SEED_WAIT_MS)
    })
    try {
      await Promise.race([seed, ceiling])
    } finally {
      clearTimeout(timer)
    }
  }

  async start(): Promise<boolean> {
    if (this.disposed) return false
    this.timing = new SessionTiming(this.opts.convId)
    this.seedConversationDigest()
    // Handoff com "permitir tudo, exceto destrutivo" (o padrão) nasce com
    // "Permitir tudo", independente do toggle global que o renderer mandou; o
    // gate destrutivo continua levando o destrutivo ao usuário — a menos que o
    // "Permitir tudo" global esteja ligado (aí é tudo mesmo).
    this.userBypass = this.opts.skipPermissions === true
    this.bypassAll = this.userBypass || this.handoffAutonomy?.permissoes === 'tudo_exceto_destrutivo'

    const cfg = loadConfig()

    // Android: só nasce ligado em projeto Android; nos outros, o agente liga com app_ativar_android.
    const androidAtStart = isAndroidProject(this.opts.cwd)
    const mcpServers: Record<string, McpServerConfig> = {
      browser: createBrowserMcpServer(this.browser),
      // Em TODA sessão (o app_chamar_usuario); o app_restart só com o coordenador e fora do Agent Manager.
      app: createAppMcpServer({
        restart: this.opts.planning ? undefined : this.restartRegistration?.request,
        cwd: this.opts.cwd,
        callId: (arquivo) => this.callIds.take(arquivo),
        onCall: (c) => emitOfficeCall({ id: c.id ?? `call-${Date.now()}`, convId: this.opts.convId, cwd: this.opts.cwd, path: c.path, mensagem: c.mensagem, at: Date.now() }),
        // O print da tarefa visual no cartão (board/printAttach.ts); o Agent Manager não tem cartão.
        attachPrint: this.opts.planning ? undefined : (p) => attachPrintFromAgent({ ...p, conversationId: this.opts.convId, cwd: this.opts.cwd }),
        // A nuvem opcional por comando (cloudTool.ts): a guarda vale para as OUTRAS conversas;
        // a desta está no meio do turno, e a troca só roda depois que ele terminar. Só
        // trabalho de verdade conta (othersWorking), não o latch de incerteza do app_restart.
        postgresCloud: this.opts.planning ? undefined : (input) => {
          const deps = cloudToolDeps(() => {
            const blocked = this.restartRegistration?.othersWorking()
            return { ok: !blocked, message: blocked ?? '' }
          })
          return deps ? runCloudTool(input, deps) : Promise.resolve({ ok: false, text: 'A troca de banco não está disponível nesta execução.' })
        },
        // Ghidra sob demanda para o rea; o Agent Manager não tem o rea. O rea guarda
        // "Ghidra ausente" enquanto vive: reconectar faz esta conversa já enxergá-lo.
        ghidra: this.opts.planning ? undefined : ghidraPreparer,
        // Sem o rea ligado não há o que reiniciar: quando ligar, ele já sobe vendo o Ghidra.
        reconnectRea: this.opts.planning ? undefined : async () => { if (this.reaEnabled) await this.q?.reconnectMcpServer('rea') },
        enableRea: this.opts.planning ? undefined : () => this.enableRea(),
        enableAndroid: this.opts.planning || androidAtStart ? undefined : () => this.enableAndroid(),
        // DeepSeek e Kimi não aceitam PDF (sonda de 26/10: bloco `document` → 400):
        // o Read de .pdf é negado no PreToolUse e cai aqui.
        readPdf: isDeepSeekModel(this.opts.model) || isKimiModel(this.opts.model),
        // Elevado (UAC/polkit): pede confirmação no gate como qualquer ferramenta; fora do Agent
        // Manager. Onde não há elevação (Mac) a ferramenta nem aparece.
        runAsAdmin: this.opts.planning || plataforma().elevacao === 'nenhuma' ? undefined : (input) => runAsAdmin(input),
        suggestPlanning: planSuggestAllowed(this.opts, cfg.sugerirPlanejamento)
          ? (motivo) => this.planSuggest.suggest(() => this.emit({ kind: 'plan-suggest', id: nextId(), motivo }))
          : undefined,
        // Pergunta que não trava (questionCards.ts): o cartão no chat, a resposta chega depois.
        askFree: (questions) => this.askFree(questions)
      })
    }
    if (androidAtStart) mcpServers.android = createAndroidMcpServer(androidSessionFor(this.opts.convId))
    if (plataforma().controleJanelas) {
      mcpServers.windows = createWindowsControlMcpServer(this.windowsControlScope)
    }
    // Chrome do usuário só com a permissão ligada; ligada no meio da conversa, entra no send().
    const chromeOn = cfg.chromeControlEnabled === true
    if (chromeOn) mcpServers.chrome = createChromeMcpServer(chromeBridge, chromeTabMemory(this.opts.convId))
    // Suporte remoto a clientes: conectar/status/desconectar, só com o recurso ativado e fora
    // do Agent Manager. As ferramentas do PC do cliente (`remoto`) entram depois de conectar.
    const suporteNaSessao = !this.opts.planning && suporteAtivado()
    if (suporteNaSessao) mcpServers[SUPORTE_SERVIDOR_INTERNO] = servidorSuporteDaConversa(this.opts.convId)
    // REA embutido (reaMcp.ts): NÃO nasce ligado — são ~170 nomes de ferramenta em toda
    // conversa (medido na bateria). O agente liga com app_ativar_engenharia_reversa.
    // Tarefas agendadas e avisos (tarefas/avisosMcp.ts): da conversa normal, com o
    // convId dela — a tarefa pertence à conversa onde foi pedida. O Agent Manager não tem.
    const tarefas = tarefasServico()
    if (tarefas && !this.opts.planning) mcpServers.avisos = createAvisosMcpServer({ servico: tarefas, convId: this.opts.convId, cwd: this.opts.cwd })
    // Trabalho em segundo plano (fundo/): registro durável para o app retomar depois de cair.
    const fundo = fundoStore()
    if (fundo && !this.opts.planning) mcpServers.fundo = createFundoMcpServer({ store: fundo, convId: this.opts.convId, cwd: this.opts.cwd })
    // Tarefa do MCP de entrada: os servidores do chamador (ex.: o do Forgia), só
    // nesta sessão. Nome reservado já foi recusado na validação; aqui não
    // sobrescreve nada por garantia.
    for (const [name, s] of Object.entries(this.opts.inboundMcp?.servers ?? {})) {
      if (mcpServers[name]) continue
      mcpServers[name] = { type: 'stdio', command: s.command, args: s.args, env: s.env }
    }
    // Only when the service is bound to an authoritative repository: without it
    // the tool would accept a memory and quietly drop it.
    const memory = memoryService()
    if (memory) {
      mcpServers.memory = createMemoryMcpServer({
        service: memory,
        vault: secretSink(),
        secretVaultEnabled,
        readSecret,
        conversationId: this.opts.convId,
        agent: 'session'
      })
    }
    // Registro de tarefas: a porta de entrada do multi-agent (item 5 do
    // subprojeto). Mesma regra do memory: só com repositório autoritativo,
    // senão a ferramenta aceitaria a tarefa e a perderia em silêncio.
    const ledger = taskLedger()
    if (ledger) {
      mcpServers.tasks = createTaskMcpServer({
        ledger,
        conversationId: this.opts.convId,
        projectCwd: this.opts.cwd,
        agent: `session:${this.opts.convId}`,
        // O escopo declarado na tarefa passa a valer no gate assim que esta
        // sessão vira o writer, e deixa de valer quando ela larga a tarefa.
        // Também roda a cada renovação de lease, então a validade acompanha a
        // posse real em vez de congelar no instante da reivindicação.
        onHold: (task, leaseExpiresAt) => {
          const held = this.scopedTasks.get(task.id)
          this.scopedTasks.set(task.id, {
            id: task.id,
            title: task.title,
            projectCwd: task.projectCwd,
            writeScope: task.writeScope,
            leaseExpiresAt,
            // Na renovação o dono já é conhecido; só a reivindicação o define.
            holder: held ? held.holder : this.claimingAgent
          })
        },
        onRelease: (taskId) => {
          this.scopedTasks.delete(taskId)
        }
      })
    }
    // Conversa de handoff: estimativa e tempo de cada etapa (entrega_*). Só nela —
    // a comum não tem envio, e o Agent Manager troca os servidores mais abaixo.
    const entregas = entregaMcpServerFor(this.opts)
    if (entregas) mcpServers.entregas = entregas
    // 2Dev aberto nesta máquina (ponte2dev/): pedidos e cofre do time, como a pessoa
    // logada nele. Fora do Agent Manager; o token do arquivo vale até o 2Dev reiniciar.
    this.ponte2dev = this.opts.planning ? null : await lerPonte2dev()
    if (this.ponte2dev) mcpServers[SERVIDOR_2DEV] = configServidor2dev(this.ponte2dev, this.opts.convId)
    // Tell the model where its per-user memory lives (and pre-load the complete catalog), so
    // "lembra disso" saves into the cache folder and recall works across chats.
    const cacheInfo = getCacheInfo()
    // No worker do app (skills/skillSync.ts): o thread principal fica livre enquanto copia.
    this.timing?.phase('mcpServers')
    await this.skills.syncManaged(cacheInfo.dir, cacheInfo.skillsDir)
    this.timing?.phase('skillsSync')
    const memoriesDir = cacheInfo.memoriesDir
    const cacheSkillsDir = cacheInfo.skillsDir
    // The CLI (driven via SDK) only discovers skills under <cwd>/.claude/skills and
    // <additionalDirectory>/.claude/skills — never under ~/.claude/skills. Hand it a
    // root whose .claude/skills is a junction to the cache skills. See skillManager.
    const nativeRoot = ensureNativeSkillRoot(cacheInfo.dir, cacheSkillsDir)
    if (nativeRoot.errors.length > 0) console.warn('[skills] native skill root:', nativeRoot.errors.join('\n'))
    const nativeSkillDirs = nativeRoot.errors.length === 0 ? [nativeRoot.root] : []
    // Só quando já existe (o store a cria no primeiro plano): diretório
    // adicional inexistente não serve para nada ao CLI.
    const planningDir = cacheInfo.dir ? planningDataDir(cacheInfo.dir) : ''
    const planningDirs = planningDir && existsSync(planningDir) ? [planningDir] : []
    // O seletor do TypeSafe substitui o catálogo: com ele escolhido e no ar,
    // nem o índice completo entra no system prompt nem as versões são marcadas
    // como entregues — desligar o recurso no meio da conversa faz o próximo
    // despacho injetar o catálogo inteiro.
    const memorySelectorActive = await memorySelectorUsesTypeSafe()
    const memorySnapshot = memorySelectorActive ? null : this.readMemoryCatalogSnapshot(memoriesDir)
    this.memoryFilesystemVersion = memorySnapshot?.filesystemVersion ?? ''
    this.memoryCatalogVersion = memorySnapshot?.version ?? ''
    this.memoryCatalogLines = memorySnapshot ? memoryCatalogIndexLines(memorySnapshot) : []
    // Catálogo de skills (skills/sessionSkillCatalog.ts); em níveis, as de nível alto e o servidor `skills`.
    const skillStart = this.skills.start(cfg)
    const highSkills = skillStart.high
    if (highSkills.warning) this.emit({ kind: 'status', id: nextId(), text: highSkills.warning })
    if (skillStart.mcpServer) mcpServers[SKILLS_MCP_SERVER] = skillStart.mcpServer
    const skillRoots = skillStart.roots
    let append = `${BROWSER_HINT}\n\n${isAndroidProject(this.opts.cwd) ? ANDROID_HINT : ANDROID_SHORT_HINT}\n\n${DOWNLOAD_HINT}\n\n${buildMemoryHint(memoriesDir)}`
    if (memorySnapshot) append += `\n\n${memorySnapshot.catalog}`
    append += `\n\n${APP_RESTART_HINT}\n\n${APP_CALL_HINT}\n\n${APP_PRINT_HINT}`
    // Regras do app para todos os usuários (resources/agent.md).
    append += `\n\n${AGENT_RULES_HINT}`
    if (ledger) append += `\n\n${TASKS_HINT}`
    // Senhas em texto puro no prompt, só com o interruptor ligado. Vai no system
    // prompt, e não anexado a cada mensagem, para a senha aparecer UMA vez por
    // sessão em vez de ser recopiada em todo turno do histórico.
    this.timing?.phase('memory')
    const secretsHint = await buildSecretsHintWithMask()
    this.timing?.phase('secrets')
    append += secretsHint.text
    if (plataforma().controleJanelas) append += `\n\n${controlHintFor(plataforma().sistema)}`
    if (chromeOn) append += `\n\n${CHROME_CONTROL_HINT}`
    if (suporteNaSessao) append += `\n\n${REMOTO_HINT}`
    if (highSkills.text) append += `\n\n${highSkills.text}`
    if (this.ponte2dev) append += `\n\n${PONTE_2DEV_HINT}`

    // Conversa nascida de um handoff do planejamento: de onde veio, onde está o
    // plano e que o roteiro vira o plano dela. `null` em qualquer outra sessão.
    const handoffBlock = handoffAppendBlock(this.opts, this.handoffAutonomy)
    if (handoffBlock) append += `\n\n${handoffBlock}`

    // Ollama Cloud routing: when the chosen model is an Ollama model, point the
    // bundled Claude Code CLI at Ollama's Anthropic-compatible API instead of
    // Anthropic. This is the same trick as `ollama launch claude` — three env
    // vars. ANTHROPIC_API_KEY MUST be cleared (empty), or the CLI prefers a
    // stored Anthropic key and ignores ANTHROPIC_BASE_URL. Since SDK `env`
    // REPLACES the subprocess environment (not merged), we spread process.env.
    const ollamaOn = isOllamaModel(this.opts.model)
    const ollamaKey = cfg.ollama.apiKey.trim()
    if (ollamaOn && !ollamaKey) {
      this.emit({
        kind: 'error',
        id: nextId(),
        text: 'Modelo do Ollama selecionado, mas falta a API key. Abra Configurações → Ollama Cloud e cole sua chave.'
      })
      return false
    }
    // GPT (Codex) routing: same trick as Ollama above, but ANTHROPIC_BASE_URL
    // points at our own local proxy (see codexProxy.ts) instead of a real
    // Anthropic-compatible endpoint — the Codex backend speaks a completely
    // different protocol, so the proxy translates in both directions.
    const openaiOn = isOpenAIModel(this.opts.model)
    if (openaiOn && !isCodexConnected()) {
      this.emit({
        kind: 'error',
        id: nextId(),
        text: 'Modelo GPT selecionado, mas não há login do ChatGPT. Abra Configurações → OpenAI e conecte sua conta.'
      })
      return false
    }
    // DeepSeek: mesmo desvio do Ollama, env montado em deepseek.ts.
    const deepseekOn = isDeepSeekModel(this.opts.model)
    const deepseekKey = deepseekOn ? (cfg.deepseek?.apiKey ?? '').trim() : ''
    if (deepseekOn && !deepseekKey) {
      this.emit({ kind: 'error', id: nextId(), text: DEEPSEEK_MISSING_KEY_ERROR })
      return false
    }
    // Kimi: o CLI fica logado na conta Claude da conversa e o roteador local
    // leva ao Kimi só os pedidos com modelo Kimi (kimi/kimiSession.ts).
    const kimiOn = isKimiModel(this.opts.model)
    let kimiRouterUrl: string | undefined
    if (kimiOn) {
      if (!kimiApiKey(cfg.kimi)) {
        this.emit({ kind: 'error', id: nextId(), text: KIMI_MISSING_KEY_ERROR })
        return false
      }
      try {
        kimiRouterUrl = (await ensureKimiRouterRunning(kimiRouterCredential, (l) => console.log(`[kimi-router] ${l}`))).baseUrl
      } catch (error) {
        this.emit({ kind: 'error', id: nextId(), text: `Não consegui iniciar o roteador do Kimi: ${String(error)}` })
        return false
      }
    }
    // A rota Ollama precisa do mesmo isolamento. A rota GPT prepara esse
    // diretório dentro de `prepareGptRuntime`, compartilhada pelo PO Luna.
    if (ollamaOn || deepseekOn) await localLeftoversSettled()
    const foreignCliConfigDir = ollamaOn || deepseekOn ? cliConfigDirWithoutStoredLogin(cacheInfo.localDir) : undefined
    // Como no GPT: sem a pasta isolada o CLI mandaria o login da Anthropic a um terceiro.
    if (deepseekOn && !foreignCliConfigDir) {
      this.emit({ kind: 'error', id: nextId(), text: DEEPSEEK_NO_CONFIG_DIR_ERROR })
      return false
    }

    let openaiEnv: typeof process.env | undefined
    if (openaiOn) {
      let detail = ''
      const runtime = await prepareGptRuntime(
        this.opts.model ?? '',
        this.opts.fastMode === true,
        (cause) => {
          detail = cause
        }
      )
      if (!runtime) {
        this.emit({
          kind: 'error',
          id: nextId(),
          text: detail
            ? `Não consegui iniciar o proxy do Codex: ${detail}`
            : 'Não consegui iniciar o proxy do Codex.'
        })
        return false
      }
      openaiEnv = runtime.env
    }

    let env = ollamaOn
      ? {
          ...process.env,
          ...(foreignCliConfigDir ? { CLAUDE_CONFIG_DIR: foreignCliConfigDir } : {}),
          ANTHROPIC_BASE_URL: OLLAMA_BASE_URL,
          ANTHROPIC_AUTH_TOKEN: ollamaKey,
          ANTHROPIC_API_KEY: '',
          ANTHROPIC_DEFAULT_SONNET_MODEL: this.opts.model,
          ANTHROPIC_DEFAULT_OPUS_MODEL: this.opts.model,
          ANTHROPIC_DEFAULT_HAIKU_MODEL: this.opts.model,
          // Sem ANTHROPIC_DEFAULT_FABLE_MODEL: com ele = modelo o CLI apresenta o
          // modelo como "Claude Fable 5" no prompt de sistema (captura de 26/10).
          CLAUDE_CODE_SUBAGENT_MODEL: this.opts.model
        }
      : openaiEnv
    if (deepseekOn && foreignCliConfigDir) {
      env = deepseekSessionEnv(process.env, this.opts.model ?? '', deepseekKey, foreignCliConfigDir)
    }

    // Conta Claude da conversa: uma conta extra roda com a pasta de login dela
    // (CLAUDE_CONFIG_DIR). A conta padrão devolve `undefined` e a sessão herda o
    // ambiente, como sempre. GPT, Ollama e DeepSeek já têm o próprio desvio acima.
    const foreignRoute = ollamaOn || openaiOn || deepseekOn
    if (!foreignRoute) env = claudeAccounts.envFor(this.opts.claudeAccountId)
    this.machineClaudeLogin = !foreignRoute && !kimiOn && env === undefined
    this.claudeAuthRoute = !foreignRoute && !kimiOn
    if (kimiOn && kimiRouterUrl) {
      // Mesma conta/pasta da conversa Claude; `sessionTasksRoot` abaixo segue a mesma pasta.
      env = kimiSessionEnv(env ?? process.env, kimiWireModel(this.opts.model ?? '', cfg.kimi), kimiRouterUrl, cfg.kimi)
      // contextLimitFor (compactação por etapa) passa a usar a janela do plano.
      setKimiContextWindow(cfg.kimi.contextWindow)
      this.watchKimiAuxReserve()
    }
    // Instruções da organização para Ollama e DeepSeek: sem proxy no meio, vão no
    // fim do append (GPT recebe no proxy do Codex; Kimi, no roteador).
    if (ollamaOn || deepseekOn) append = withOrgInstructionsAppend(append, cfg.externalOrgInstructions)

    // The bundled CLI receives this environment rather than inheriting our
    // process. Task snapshots must resolve from that same effective root.
    this.sessionTasksRoot = env?.CLAUDE_CONFIG_DIR

    // Última barreira: o sentinel `auto` (ou qualquer texto fora da escada)
    // nunca vira `--effort`, e um degrau acima do teto do modelo é recortado.
    const effort = sdkEffort(this.opts.model, this.opts.effort)
    const withThinking = this.opts.model?.startsWith('claude-') || kimiOn
    const options: Options = {
      cwd: this.opts.cwd,
      model: kimiOn ? kimiWireModel(this.opts.model ?? '', cfg.kimi) : this.opts.model,
      ...(effort ? { effort: effort as Options['effort'] } : {}),
      // Pensamento visível: os modelos Claude novos mandam o bloco de pensamento
      // vazio por padrão ("omitted"); pedindo o resumo, o chat consegue mostrá-lo.
      ...(withThinking ? { thinking: { type: 'adaptive', display: 'summarized' } as Options['thinking'] } : {}),
      // Resumo ao vivo de cada subagente (~30 s, no `task_progress`): só no Claude,
      // que reaproveita o cache; nos outros seria um pedido extra sem cache.
      // `promptSuggestions` fica desligado por decisão do usuário: sugestão vai
      // para o quadro de tarefas, opcional, nunca um chip ao fim de toda resposta.
      ...(withThinking ? { agentProgressSummaries: true } : {}),
      // Modo rápido: only sent when the chosen model actually supports it — the
      // API rejects a fast-mode request on an unsupported model instead of
      // quietly serving it at standard speed.
      // GPT models carry fast mode in the Codex request body instead (see the
      // ANTHROPIC_AUTH_TOKEN suffix below) — `settings.fastMode` is Anthropic-only.
      // autoMemoryEnabled: false — a memória do usuário é a pasta do app
      // (memoriesDir, via memory_propose). Ligada, a auto-memória do CLI põe no
      // preset claude_code uma seção "# Memory" apontando para
      // ~/.claude/projects/<cwd>/memory, e o modelo (o Agent Manager sobretudo)
      // lê e grava na pasta errada.
      settings: {
        autoMemoryEnabled: false,
        // Plugins que o app desliga nas sessões dele (sessionTuning.ts): na subida, camada flag.
        enabledPlugins: pluginsDesligados(loadConfig().ponytailLigado),
        ...(this.opts.fastMode && fastModeTransport(this.opts.model) === 'anthropic-setting'
          ? { fastMode: true }
          : {})
      },
      // TodoWrite/TaskCreate sempre: é o plano do agente que vira cartão no Quadro (todoToolsEnv.ts).
      // Conversa de handoff: até 6 subagentes ao mesmo tempo (sessionTuning.ts).
      // Compactação: 500k no modelo de 1M, limite nos menores (sessionTuning.ts). O Kimi
      // já traz a dele (teto de 2 MB por pedido do provedor) e não é sobrescrito.
      env: { ...(kimiOn ? {} : autoCompactEnv(this.opts.model, compactarEm(process.env['AGENTCODE_COMPACTAR_EM']), !this.opts.handoff)), ...toolSearchEnv(process.env['AGENTCODE_TOOL_SEARCH'], kimiOn || openaiOn ? 'outro' : 'anthropic'), ...withTodoTools(env), ...handoffSessionEnv(this.opts) },
      ...(openaiOn ? { maxTurns: OPENAI_MAX_TURNS } : {}),
      // The memories folder lives outside the project cwd, so allow it explicitly —
      // otherwise the workspace boundary would block reading/writing memory files.
      // A pasta dos planejamentos (<dataDir>/planning) também: a conversa de
      // handoff lê os cards de lá sem pedir permissão. Gravar nela o Manager não
      // grava (fora do projeto = fora do escopo do _sandbox).
      additionalDirectories: [
        ...new Set([memoriesDir, cacheSkillsDir, ...planningDirs, ...nativeSkillDirs, ...skillRoots])
      ],
      skills: skillStart.sdkSkills,
      // Resume a previous SDK session (loads its history) when continuing an old chat.
      ...(this.opts.resume ? { resume: this.opts.resume } : {}),
      ...(this.sessionStore
        ? {
            // Conta extra no macOS: retoma da pasta da conta, não da pasta temporária sem login (D76).
            sessionStore: retomarNaPastaDaConta(this.sessionStore, env?.CLAUDE_CONFIG_DIR),
            sessionStoreFlush: 'eager' as const,
            loadTimeoutMs: SESSION_STORE_LOAD_TIMEOUT_MS
          }
        : {}),
      // Run the bundled Claude Code CLI under system Node rather than the
      // Electron binary, which would otherwise be picked up as the runtime.
      executable: 'node',
      includePartialMessages: true,
      permissionMode: 'default',
      settingSources: withoutUserSettings() ? ['project', 'local'] : ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code', append },
      // O time de especialistas. Cada um só entra com o serviço de que depende
      // no ar — anunciar um crítico sem registro de tarefas seria oferecer ao
      // modelo um papel que falha na primeira chamada.
      agents: buildSpecialistAgents({ ledger: !!ledger, memory: !!memory, model: this.opts.model }),
      mcpServers,
      hooks: {
        // `additionalContext` is the Agent SDK's supported live injection
        // channel. It reaches the request without being written into the user's
        // message history, unlike prefixing the SDK user payload.
        UserPromptSubmit: [{ hooks: [async () => {
          if (appRestart?.reserved) return { decision: 'block' as const, reason: 'Reinício reservado; novo turno recusado.' }
          // Atualização agendada: turno novo recusado; o turno em curso segue com as ferramentas dele.
          if (appRestart?.updateHold) return { decision: 'block' as const, reason: UPDATE_HOLD_MESSAGE }
          this.beginTurn()
          // Início de turno: o contexto vai SEMPRE, mesmo igual ao anterior.
          const live = await this.buildLiveRequestContext()
          this.lastLiveContext = composeRequestContext(live)
          const parts = this.docsParaEntrega(live)
          const context = composeRequestContext(parts)
          this.contextCapture.hook(parts, 'hook-start')
          return {
            hookSpecificOutput: {
              hookEventName: 'UserPromptSubmit' as const,
              additionalContext: context
            }
          }
        }] }],
        // A tool batch is the Agent SDK's documented point immediately before
        // the following model call. Rebuild here so a docs edit made while a
        // tool ran is present on that provider request as well — but only when
        // something CHANGED: the block already sent stays in the conversation,
        // and resending an identical copy per tool batch only piles up context
        // (and hook-*-additionalContext.txt files on disk).
        PostToolBatch: [{ hooks: [async () => {
          const live = await this.buildLiveRequestContext()
          const full = composeRequestContext(live)
          if (full === this.lastLiveContext) return {}
          this.lastLiveContext = full
          const parts = this.docsParaEntrega(live)
          const context = composeRequestContext(parts)
          if (!context) return {}
          this.contextCapture.hook(parts, 'hook-mid')
          return {
            hookSpecificOutput: {
              hookEventName: 'PostToolBatch' as const,
              additionalContext: context
            }
          }
        }] }],
        PreToolUse: [{ hooks: [async (input) => {
          if (input.hook_event_name !== 'PreToolUse') return {}
          const name = input.tool_name
          if (name === OFFICE_CALL_TOOL) this.callIds.note(input.tool_input, input.tool_use_id)
          // Dentro de subagente: liga o agent_id à trilha (fim pelo SubagentStop).
          if (input.agent_id) this.agentTasks.noteHookTool(input.agent_id, input.tool_use_id)
          if (appRestart?.reserved && name !== 'mcp__app__app_restart') {
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const,
              permissionDecisionReason: 'Reinício preparado. Termine o turno sem iniciar outro trabalho.' } }
          }
          const waitingPlan = this.planSuggest.blocks(name)
          if (waitingPlan) {
            this.markActivity()
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const,
              permissionDecisionReason: waitingPlan } }
          }
          // Agent Manager: a política do planejamento também aqui, não só no
          // canUseTool — um `allow` do settings.json pula o canUseTool, não o
          // PreToolUse. Negada, a ferramenta não roda e o SDK não dispara
          // PostToolUse nem PostToolUseFailure para ela: registrá-la em voo a
          // deixaria presa (e o reinício bloqueado). Com `ask` ela ainda pode
          // rodar, então segue o registro de sempre abaixo. Assíncrona: confere o
          // caminho REAL das escritas (junction/symlink para fora do _sandbox).
          const planning = await planningPreToolDecision(this.opts, name, input.tool_input)
          if (planning?.decision === 'deny') {
            this.markActivity()
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const,
              permissionDecisionReason: planning.reason } }
          }
          if (pdfReadDenied(this.opts.model, name, input.tool_input)) {
            this.markActivity()
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const,
              permissionDecisionReason: READ_PDF_DENY_REASON } }
          }
          // Suporte remoto: o gate também aqui (um `allow` do settings.json pula o
          // canUseTool) e o registro local de toda chamada ao PC do cliente.
          const remotoInput = (input.tool_input ?? {}) as Record<string, unknown>
          const remotoPre = remotoPreToolDecision(name, remotoInput, loadConfig().suporteRemotoEnabled)
          if (remotoPre?.decision === 'deny') {
            this.markActivity()
            suporteRemoto().registrarDecisao(this.opts.convId, name, remotoInput, input.tool_use_id, false)
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const,
              permissionDecisionReason: remotoPre.reason } }
          }
          suporteRemoto().registrarDecisao(this.opts.convId, name, remotoInput, input.tool_use_id, true)
          // SDK task-level snapshots cover managed tasks, but arbitrary shell,
          // remote agents, custom MCPs and cron may outlive that registry.
          if (!VERIFIED_TOOLS.includes(name)) this.restartOpaqueCalls.add(input.tool_use_id)
          // Trabalho lançado DESTACADO não termina quando a chamada retorna. Bash e
          // Agent em segundo plano são tarefas do SDK: a incerteza vale até o
          // próximo `background_tasks_changed`, e daí em diante manda a contagem
          // real (um comando que já terminou não trava mais o reinício). Cron,
          // gatilho remoto e workflow ficam fora dessa lista: incerteza permanente.
          if (startsDetachedWork(name, input.tool_input)) {
            if (name === 'Bash' || name === 'Agent' || name === 'Task') this.restartDetachedCalls.add(input.tool_use_id)
            else this.restartUncertain = true
          }
          // Qualquer ferramenta (verificável ou não) estende a tolerância de
          // silêncio: build e download legítimos passam minutos sem emitir.
          this.toolsInFlight.add(input.tool_use_id)
          this.markActivity()
          // Subagente lançado pelo agente PRINCIPAL: a busca nova (árvore em degraus; IA só na dúvida, D77)
          // escolhe as memórias da tarefa dele e elas vão no começo do prompt, via `updatedInput`. Antes
          // era o Sonnet lendo o acervo todo (CHECKLIST 3.5). Modo TypeSafe, nada escolhido ou falha =
          // input intacto; se a busca falhar, ela mesma volta ao Sonnet de sempre.
          const updatedInput = (name === 'Agent' || name === 'Task') && !input.agent_id
            ? await subagentMemoryInput(input.tool_input, {
              select: (dir, query, deps) => selectMemoriesWithBuscaNova(dir, query, { ...deps, convId: this.opts.convId }),
              dir: getCacheInfo().memoriesDir,
              conversation: (max) => this.conversationDigest.render(max),
              env: claudeAccounts.envFor(this.opts.claudeAccountId),
              context: buildContextStamp(this.lastMessageOrigin)
            })
            : null
          const withInput = updatedInput ? { updatedInput } : {}
          if (planning) {
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: planning.decision,
              permissionDecisionReason: planning.reason, ...withInput } }
          }
          // 2Dev: o gate pergunta ao 2Dev a cada chamada; um `allow` do settings.json
          // pularia o canUseTool, então `ask` força a passagem por ele.
          if (name.startsWith(PREFIXO_2DEV)) {
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'ask' as const,
              permissionDecisionReason: 'Ferramenta do 2Dev: o 2Dev decide se precisa da confirmação do usuário.', ...withInput } }
          }
          // Destrutivo: um `allow` do settings.json pularia o canUseTool (e o gate
          // destrutivo dele); `ask` força a passagem pelo gate, que leva à UI.
          // Com o "Permitir tudo" do usuário, o destrutivo também passa direto.
          const destructive = !this.userBypass && destructiveCommandReason(name, (input.tool_input ?? {}) as Record<string, unknown>, this.opts.cwd)
          if (destructive) {
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'ask' as const,
              permissionDecisionReason: `Comando destrutivo (${destructive}): precisa da confirmação do usuário.`, ...withInput } }
          }
          if (remotoPre?.decision === 'ask') {
            return { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'ask' as const,
              permissionDecisionReason: remotoPre.reason, ...withInput } }
          }
          return updatedInput ? { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, updatedInput } } : {}
        }] }],
        // Uma ferramenta que retornou (com sucesso ou erro) acabou. Sem estes dois,
        // a incerteza nunca é retirada e o reinício fica bloqueado para sempre.
        PostToolUse: [{ hooks: [async (input) => {
          if (input.hook_event_name === 'PostToolUse') {
            this.restartOpaqueCalls.delete(input.tool_use_id)
            this.detachedReturned(input.tool_use_id)
            this.toolsInFlight.delete(input.tool_use_id)
            this.markActivity()
            suporteRemoto().registrarResultado(input.tool_use_id, (input.tool_response as { isError?: unknown } | null | undefined)?.isError === true)
            if (!input.agent_id) this.stageCompaction?.observeTool(input.tool_name, input.tool_input, input.tool_response)
            // Handoff: o aviso de prazo da etapa (80% e 100%, uma vez por marco).
            // Só texto anexado — nunca interrompe; null no resto (handoffDeadlineHook.ts).
            const notice = [await sessionDeadlineNotice(this.opts, input.agent_id), this.planReminderFor(input.tool_name, input.agent_id),
              visualGateReminder(this.visualGate, input.tool_name, input.tool_input, { isSubagent: Boolean(input.agent_id), inTurn: this.turnActive }),
              this.fundoReminderFor(input.tool_name, input.tool_input, input.agent_id),
              this.laco.notar(input.agent_id, input.tool_name, input.tool_input),
              mergeConflictReminder(this.mergeConflict, input.tool_name, input.tool_input, input.tool_response)]
              .filter(Boolean).join('\n\n')
            if (notice) return { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: notice } }
          }
          return {}
        }] }],
        PostToolUseFailure: [{ hooks: [async (input) => {
          if (input.hook_event_name === 'PostToolUseFailure') {
            this.restartOpaqueCalls.delete(input.tool_use_id)
            this.detachedReturned(input.tool_use_id)
            this.toolsInFlight.delete(input.tool_use_id)
            this.markActivity()
            suporteRemoto().registrarResultado(input.tool_use_id, true)
            // git merge/pull com conflito sai com erro: a regra de juntar os dois lados vem aqui.
            const conflito = [mergeConflictReminder(this.mergeConflict, input.tool_name, input.tool_input, input.error),
              this.laco.notar(input.agent_id, input.tool_name, input.tool_input)].filter(Boolean).join('\n\n')
            if (conflito) return { hookSpecificOutput: { hookEventName: 'PostToolUseFailure' as const, additionalContext: conflito } }
          }
          return {}
        }] }],
        // Handoff: a automática fica para depois de fechar a etapa, até o teto do
        // modelo (stageCompaction.ts). Manual e as outras conversas: passa sempre.
        PreCompact: [{ hooks: [async (input) => {
          if (input.hook_event_name !== 'PreCompact' || !this.stageCompaction) return {}
          const ceiling = stageCompactCeiling(this.sessionModel || this.opts.model)
          if (this.stageCompaction.decide(input.trigger, this.lastContextTokens, ceiling) === 'allow') return {}
          if (this.stageCompaction.takeDeferredNotice()) {
            this.emit({ kind: 'status', id: nextId(), text: 'Compactação adiada até o agente fechar a etapa em andamento.' })
          }
          return { decision: 'block' as const, reason: 'Etapa do handoff em andamento: compacta ao fechá-la.' }
        }] }],
        // Fim do subagente pelo hook: rede de segurança do task_notification,
        // com dedupe no tradutor (agentTasks.ts). Nunca altera o subagente.
        SubagentStop: [{ hooks: [async (input) => {
          this.emitSubagentStop(input)
          return {}
        }] }]
      },
      // Always route through our gate. "Allow all" is handled inside
      // handlePermission via the bypassAll flag so it can be toggled live.
      canUseTool: async (toolName, input, options) => {
        const result = await this.handlePermission(toolName, input, options?.agentID)
        // Negada aqui, a ferramenta não roda e o SDK não dispara PostToolUse nem
        // PostToolUseFailure: o registro feito no PreToolUse ficaria preso (o
        // watchdog tolerando silêncio e o reinício bloqueado para sempre).
        if (result.behavior === 'deny' && options?.toolUseID) {
          this.restartOpaqueCalls.delete(options.toolUseID)
          this.toolsInFlight.delete(options.toolUseID)
          // A resposta do usuário volta como deny: o tool_result dela não é erro.
          if (toolName === 'AskUserQuestion' && result.message.startsWith(USER_ANSWERED_PREFIX)) this.answeredQuestionIds.add(options.toolUseID)
        }
        if (result.behavior === 'deny') suporteRemoto().registrarDecisao(this.opts.convId, toolName, input, options?.toolUseID, false)
        return result
      }
    }
    // Sessão do Agent Manager (Tela de Planejamento): só `planning` + `memory`,
    // o prompt dele + a memória, sem subagentes — ver planning/planningSession.ts.
    if (this.opts.planning) {
      applyPlanningSessionOptions(options, {
        projectCwd: this.opts.cwd,
        slug: this.opts.planning.slug,
        // O chamado também vale no Manager (o 'app' dele só tem o app_chamar_usuario).
        // Navegador, Chrome e Windows também no Manager: ler páginas, automatizar e testar enquanto planeja.
        memoryBlocks: [
          memory ? buildMemoryHint(memoriesDir) : '',
          memorySnapshot?.catalog ?? '',
          APP_CALL_HINT,
          BROWSER_HINT,
          chromeOn ? CHROME_CONTROL_HINT : '',
          plataforma().controleJanelas ? controlHintFor(plataforma().sistema) : '',
          highSkills.text
        ],
        guidance: loadConfig().handoff
      })
    }

    if (this.disposed) return false
    const sentAppend = typeof options.systemPrompt === 'object' && !Array.isArray(options.systemPrompt) && options.systemPrompt?.type === 'preset'
      ? options.systemPrompt.append ?? '' : ''
    this.contextCapture.configure(sentAppend, secretsHint.secrets, options.agents ?? {})
    this.timing?.phase('options')
    this.mcpServersAtStart = { ...(options.mcpServers ?? {}) }
    try {
      this.q = query({ prompt: this.input, options })
      this.timing?.phase('query')
    } catch (err) {
      this.emit({ kind: 'error', id: nextId(), text: `Agent failed to start: ${String(err)}` })
      return false
    }
    void this.consumeMessages(this.q)
    // Suporte remoto: o `remoto` (PC do cliente) entra e sai desta sessão por setMcpServers,
    // só se esta conversa for a dona da sessão de suporte. Fora do Agent Manager.
    this.suporteLigacao?.desligar()
    this.suporteLigacao = this.opts.planning
      ? null
      : ligarSessaoDoAgente({
          convId: this.opts.convId,
          base: options.mcpServers ?? {},
          consulta: () => this.q,
          aoFalhar: (text) => this.emit({ kind: 'status', id: nextId(), text }),
          extras: () => this.lateServers
        })
    void this.suporteLigacao?.aplicar()
    // Processing rows left by a crashed/restarted session is safe: the queue
    // claims in sequence order and rows are completed only after handing the
    // exact SDK message to the input stream.
    if (this.inputQueueRepository) {
      void this.inputQueueRepository.recoverAgentInput(this.opts.convId)
        .then(() => this.drainPersistedInputs())
        .catch((error) => console.warn('[agent-input-queue] recovery failed:', error))
    }
    return true
  }

  /**
   * Liga um servidor MCP com a sessão aberta. O setMcpServers SUBSTITUI a lista: repete os da
   * subida (os internos não podem sair), os já ligados depois e o `suporte`/`remoto` do suporte
   * remoto, que entram e saem por fora (suporteRemoto/sessaoMcp.ts) — na mesma fila dele.
   * Devolve o erro do SDK para esse servidor, ou '' se ligou.
   */
  private ligarServidorTardio(nome: string, servidor: McpServerConfig): Promise<string> {
    const troca = async (): Promise<string> => {
      if (!this.q) return 'A sessão ainda não subiu; tente de novo.'
      const { [SUPORTE_SERVIDOR_INTERNO]: suporteDaSubida, ...daSubida } = this.mcpServersAtStart
      const doSuporte = this.suporteLigacao?.servidores() ?? (suporteDaSubida ? { [SUPORTE_SERVIDOR_INTERNO]: suporteDaSubida } : {})
      const result = await this.q.setMcpServers({ ...daSubida, ...this.lateServers, ...doSuporte, [nome]: servidor })
      const error = result.errors?.[nome]
      if (error) return error
      this.lateServers[nome] = servidor
      return ''
    }
    return this.suporteLigacao ? this.suporteLigacao.naFila(troca) : troca()
  }

  /** Liga o MCP "rea" nesta sessão (app_ativar_engenharia_reversa). */
  private async enableRea(): Promise<string> {
    if (this.reaEnabled) return 'O rea já está ligado nesta conversa: procure as ferramentas com ToolSearch (mcp__rea__...).'
    const rea = reaMcpConfig()
    if (!rea) return 'O rea não está instalado nesta cópia do app.'
    if (!this.q) return 'A sessão ainda não subiu; tente de novo.'
    const error = await this.ligarServidorTardio('rea', rea)
    if (error) return `O rea não subiu: ${error}`
    this.reaEnabled = true
    return 'Rea ligado nesta conversa. Procure as ferramentas com ToolSearch (mcp__rea__...), por exemplo "binary_session".'
  }

  /** Liga o MCP "android" nesta sessão (app_ativar_android). */
  private async enableAndroid(): Promise<string> {
    if (this.lateServers.android || this.mcpServersAtStart.android) return 'As ferramentas de Android já estão ligadas: procure com ToolSearch (mcp__android__...).'
    if (!this.q) return 'A sessão ainda não subiu; tente de novo.'
    const error = await this.ligarServidorTardio('android', createAndroidMcpServer(androidSessionFor(this.opts.convId)))
    if (error) return `O Android não subiu: ${error}`
    return `Android ligado nesta conversa. Procure as ferramentas com ToolSearch (mcp__android__...).\n\n${ANDROID_HINT}`
  }

  /** Permissão do Chrome ligada com a sessão aberta: entra antes da próxima mensagem. Desligada, o gate nega. */
  private async enableChromeIfTurnedOn(): Promise<string> {
    if (!this.q || loadConfig().chromeControlEnabled !== true) return ''
    if (this.lateServers.chrome || this.mcpServersAtStart.chrome) return ''
    try {
      const error = await this.ligarServidorTardio('chrome', createChromeMcpServer(chromeBridge, chromeTabMemory(this.opts.convId)))
      if (error) return ''
    } catch {
      return '' // tenta de novo na próxima mensagem
    }
    return CHROME_ENABLED_NOTE
  }

  private async drainPersistedInputs(): Promise<void> {
    if (!this.inputQueueRepository || this.disposed) return
    const run = this.inputDrain.then(async () => {
      // The SDK may still be processing the item previously pushed. Keep the
      // durable queue strictly FIFO: only the terminal result for that item
      // may clear currentInputId and schedule the next claim.
      if (this.currentInputId !== null) return
      const item = await this.inputQueueRepository!.claimNextAgentInput(this.opts.convId)
      if (!item || this.disposed) return
      try {
        // Reserve the slot before handing the message to the SDK. A synchronous
        // push/result callback must observe the same item, and no other drain
        // may claim the next row until this one reaches a terminal result.
        this.currentInputId = item.id
        this.pushInput(item.message)
        const uuid = (item.message as { uuid?: unknown }).uuid
        if (typeof uuid === 'string') {
          this.turns.pushed(uuid)
          this.contextCapture.activate(uuid)
        }
      } catch (error) {
        if (this.currentInputId === item.id) this.currentInputId = null
        await this.inputQueueRepository!.requeueAgentInput(item.id, String(error)).catch(() => undefined)
        void this.drainPersistedInputs()
      }
    })
    this.inputDrain = run.catch(() => undefined)
    await run
  }

  private async enqueueInput(message: SDKUserMessage, messageUuid: string): Promise<void> {
    if (this.queryDied) {
      // O iterador do SDK lançou ou acabou no meio do turno (o `error` dele já
      // saiu): ninguém mais lê `input`.
      // Empurrar aqui sumia com a mensagem em silêncio e o turno dela ficava
      // "trabalhando" para sempre na tela — agora ele termina em erro, com o id dele.
      this.emit({
        kind: 'error',
        id: nextId(),
        text: 'Agent stopped: a sessão do agente já tinha encerrado; esta mensagem não foi enviada.',
        turnIds: [messageUuid]
      })
      this.markTurnIdle()
      return
    }
    if (!this.inputQueueRepository) {
      this.pushInput(message)
      this.turns.pushed(messageUuid)
      this.contextCapture.activate(messageUuid)
      return
    }
    await this.inputQueueRepository.enqueueAgentInput(this.opts.convId, message, messageUuid)
    await this.drainPersistedInputs()
  }

  /** Entrega ao SDK; antes do `init` dele, a sessão passa a contar como ocupada (ver `restartInitializing`). */
  private pushInput(message: SDKUserMessage): void {
    if (!this.sdkInitSeen) this.restartInitializing = true
    this.input.push(message)
  }

  private async consumeMessages(q: NonNullable<typeof this.q>): Promise<void> {
    let failure: { error: unknown } | null = null
    try {
      for await (const message of q) {
        if (!this.disposed) this.handleMessage(message)
      }
    } catch (err) {
      failure = { error: err }
    } finally {
      this.streamEnded(failure)
      this.markTurnIdle()
      if (this.q === q) this.q = null
    }
  }

  /**
   * O stream do SDK acabou, lançando (`failure`) ou não. Com o turno aberto sai
   * UM terminal `incomplete` — sem ele, o fim sem exceção (CLI que saiu no meio
   * do turno) deixava a tela "trabalhando" para sempre — e a sessão passa a
   * morta (`isAlive`): a retomada não pode sumir num `input` sem leitor nem o
   * Automático reaproveitá-la. Fim limpo fora de turno segue como antes (não é
   * falha a avisar). Sessão descartada não avisa.
   */
  private streamEnded(failure: { error: unknown } | null): void {
    const turnOpen = this.turnActive
    if (!failure && !turnOpen) return
    this.queryDied = true
    // O processo do turno abortado por travamento morrendo depois: o terminal já saiu.
    if (this.stallAborted && !turnOpen) return
    // O fim do stream encerra o que estava em aberto — ou é o rabo do último turno.
    const turnIds = this.turns.died()
    // Erro também encerra o turno: o primeiro turno de um handoff acabou.
    this.handoffFirstTurnDone = true
    if (this.disposed) return
    const usageExhausted = failure ? isUsageExhausted(failure.error) || this.quotaRejected : false
    const ids = turnIds ? { turnIds } : {}
    if (failure) {
      this.emit({
        kind: 'error',
        id: nextId(),
        text: `Agent stopped: ${String(failure.error)}`,
        usageExhausted,
        ...(turnOpen ? { incomplete: true, ...(usageExhausted ? {} : { retryable: true }) } : {}),
        ...ids
      })
    } else {
      this.emit({
        kind: 'error',
        id: nextId(),
        text: 'A sessão do agente encerrou no meio do turno, sem resposta final — retomando de onde parou.',
        incomplete: true,
        retryable: true,
        ...ids
      })
    }
    if (turnOpen) {
      logSession('stream-ended', { convId: this.opts.convId, threw: !!failure, usageExhausted, ...(turnIds ? { turnIds } : {}) })
    }
  }

  async send(
    text: string,
    images?: ImageAttachment[],
    messageUuid?: string,
    origin: MessageOrigin = 'pc',
    messageKind: AgentMessageKind = 'normal'
  ): Promise<void> {
    appRestart?.assertOpen()
    this.timing?.turnStart()
    // "/compact [instruções]" é comando do CLI: ele só o reconhece com o texto
    // CRU no início da mensagem — com o carimbo de contexto na frente, chegava
    // ao modelo como texto comum. Vai sozinho, sem carimbo, catálogos nem nota
    // de cancelamento (verificado contra o CLI 0.3.296: emite compact_boundary
    // e fecha o turno com um `result` vazio).
    if (messageKind === 'normal' && isCompactCommand(text)) {
      await this.sendCompactCommand(text.trim(), messageUuid)
      return
    }
    this.beginTurn()
    // Registro de decisões: este turno ganha um id (o da mensagem), e a mensagem é a reação ao turno anterior.
    const turnoId = messageUuid || randomUUID()
    if (messageKind === 'normal') {
      this.planSuggest.newTurn()
      if (this.ultimoTurnoId) {
        registrarDecisao({ tipo: 'rotulo.reacao', convId: this.opts.convId, turnoId: this.ultimoTurnoId, dados: { reacao: reacaoDe(text), palavras: text.split(/\s+/).filter(Boolean).length } })
      }
      this.ultimoTurnoId = turnoId
      this.ferramentasNoTurno = 0
    }
    // Nem a verificação do espelho do turno anterior (`handoffReady`, lê o banco)
    // nem o reparo dele seguram o envio: o SDK segue pelo transcript local — o
    // `mirror_error` não afeta o subprocesso — e o reparo roda em segundo plano
    // (mirrorRepair.ts). Quem precisa do espelho verificado (troca de provedor,
    // retomada pelo banco) espera por ele lá.
    this.quotaRejected = false
    // A escolha de memórias pelo Haiku (~3,5 s) só depende do texto: começa já,
    // em paralelo com os catálogos e o contexto de outras conversas, e é
    // esperada lá embaixo. UMA decisão por mensagem do usuário — não no hook de
    // request, que roda outra vez a cada volta do loop de ferramentas.
    const selectionTurn = ++this.memorySelectionTurn
    const contextStamp = buildContextStamp(origin)
    const useTypeSafe = await memorySelectorUsesTypeSafe()
    const haikuChoice = useTypeSafe
      ? null
      : (async () => {
          // A escolha vê a conversa ATÉ antes desta mensagem (ela vai à parte): o envio não espera a
          // escolha (P36), então a mensagem atual pode entrar no resumo antes de a escolha lê-lo.
          const ateAqui = this.conversationDigest.marca
          await this.awaitConversationSeed()
          // Busca nova é a escolha padrão e única (usuário, 29/11); se falhar, ela mesma volta ao Sonnet lendo tudo.
          return chooseTurnMemories(getCacheInfo().memoriesDir, text, this.injectedMemories, (dir, query) =>
            selectMemoriesWithBuscaNova(dir, query, {
              convId: this.opts.convId,
              turnoId,
              env: claudeAccounts.envFor(this.opts.claudeAccountId),
              conversation: (max) => this.conversationDigest.render(max, ateAqui),
              context: contextStamp
            }),
            this.opts.cwd
          )
        })()
    // Se um passo abaixo lançar antes do await, a rejeição não fica solta.
    haikuChoice?.catch(() => undefined)
    // O Skillado decide em paralelo, vendo a conversa ATÉ antes desta mensagem (como a escolha de memórias).
    const skilladoMarca = this.conversationDigest.marca
    const skilladoChoice =
      messageKind === 'normal' && skilladoLigado()
        ? this.awaitConversationSeed()
            .then(() => this.skillado.decidir(text, this.conversationDigest.render(900, skilladoMarca), turnoId))
            .catch(() => ({ bloco: '', decisao: null }))
        : null
    // As quatro etapas de preparo são independentes e rodavam uma depois da outra (P64: só o catálogo
    // de skills leva ~1,8–2 s; o preparo era a SOMA delas). Agora em paralelo: o tempo é o da mais lenta.
    // A presença (quem trabalha agora) vai antes, com o pedido, para as outras conversas já verem.
    if (messageKind === 'normal' && !this.disposed) presenceUpdate(this, this.opts.convId, this.opts.cwd, { question: text })
    const [memoryCatalogUpdate, skillCatalogUpdate, projectsCatalogUpdate, crossUpdate, historyUpdate] = await Promise.all([
      this.refreshMemoriesIfChanged().finally(() => this.timing?.mark('memoryCatalog')),
      this.skills.refresh().finally(() => this.timing?.mark('skillCatalog')),
      this.refreshProjectsIfChanged(),
      messageKind === 'normal' ? this.crossConversationContext() : Promise.resolve(''),
      messageKind === 'normal' ? this.recentHistoryOnce() : Promise.resolve('')
    ])
    this.timing?.mark('catalogs')
    // `/nome` de skill de nível baixo (com a lista já atualizada): o CLI não a carrega.
    if (messageKind === 'normal') text = this.skills.rewriteCommand(text)
    // O Chrome mexe nos servidores do CLI, como o recarregar das skills: depois delas, por segurança.
    const othersUpdate = [historyUpdate, crossUpdate, await this.enableChromeIfTurnedOn()].filter(Boolean).join('\n\n')
    this.timing?.mark('otherConversations')
    this.providerContinuation = false
    const uuid = turnoId
    const receiptText = text.length > 500 ? `${text.slice(0, 500)}…` : text
    this.submittedMessages.set(uuid, receiptText)
    if (this.submittedMessages.size > 100) {
      const oldest = this.submittedMessages.keys().next().value
      if (oldest) this.submittedMessages.delete(oldest)
    }
    // If the user manually canceled the previous turn, neutralize it: the SDK
    // still carries the interrupted request (and any partial reply) in context,
    // so prefix a clear note telling the model to ignore that canceled exchange.
    let taskText = text
    let cancelNote: string | undefined
    // Parada logo depois do Enter, esta mensagem não sai: a nota volta para a próxima.
    const tookTurnCancel = this.canceledPending
    if (this.canceledPending || this.canceledUnsent) {
      const note = this.canceledPending
        ? '[Observação do sistema: o usuário CANCELOU manualmente a solicitação anterior e a resposta parcial a ela. ' +
          'Desconsidere por completo aquela solicitação cancelada e a resposta interrompida — trate como se nunca ' +
          'tivessem existido — e atenda apenas à mensagem a seguir.]'
        : '[Observação do sistema: o usuário cancelou a mensagem anterior antes de ela chegar a você; ela não faz ' +
          'parte desta conversa. Atenda apenas à mensagem a seguir.]'
      this.canceledPending = false
      this.canceledUnsent = false
      cancelNote = note
      taskText = text ? `${note}\n\n${text}` : note
    }
    // O Scrum Master parou este envio (scrum/scrumMaster.ts): a próxima mensagem,
    // venha de onde vier, leva a nota uma vez — conferir os arquivos antes de seguir.
    const scrumNote = activeScrumMaster()?.takeStopNote(this.opts.convId) ?? null
    if (scrumNote) {
      cancelNote = cancelNote ? `${scrumNote}\n\n${cancelNote}` : scrumNote
      taskText = taskText ? `${scrumNote}\n\n${taskText}` : scrumNote
    }
    const outText = taskText
    // The complete docs outline is generated by live request hooks, not copied
    // into history or passed to vision relay. Relevant memories go in the
    // message (Haiku/lexical) or in the hook (TypeSafe) — see below.
    const stamp = contextStamp
    this.lastMessageOrigin = origin
    this.activeMemoryQuery = outText
    let relevantMemory = ''
    this.memoriaAtrasada = null
    if (haikuChoice) {
      // Modo Haiku (padrão): ele escolhe vendo a conversa (busca lexical se não
      // decidir) e as memórias vão na mensagem; o hook leva só os docs.
      // O envio não espera a escolha além de ESPERA_MEMORIA_MS depois das outras etapas (P36): a
      // árvore decide em < 0,3 s e cabe; quando a IA ainda está decidindo (2,5–6 s), a mensagem sai e
      // as memórias entram pelo gancho nas chamadas seguintes do agente, assim que chegarem.
      const pronta = await Promise.race([haikuChoice, new Promise<null>((r) => setTimeout(() => r(null), ESPERA_MEMORIA_MS))])
      if (pronta) {
        relevantMemory = pronta.block
        this.timing?.mark('memorySelection')
        this.activeMemorySelection = Promise.resolve({ block: '', relPaths: pronta.relPaths })
        if (selectionTurn === this.memorySelectionTurn) recordUsedMemories(this.opts.convId, pronta.relPaths)
      } else {
        this.timing?.mark('memoryDeferred')
        const atrasada = { valor: { block: '', relPaths: [] } as MemorySelection }
        this.memoriaAtrasada = atrasada
        this.activeMemorySelection = haikuChoice
          .then((chosen) => {
            if (selectionTurn !== this.memorySelectionTurn) return atrasada.valor
            this.timing?.mark('memorySelection')
            recordUsedMemories(this.opts.convId, chosen.relPaths)
            // Foi pelo gancho, mas o contexto do gancho FICA no histórico (o transcript grava
            // `hook_additional_context`), então conta como já enviada: não repetir a cada mensagem
            // (docs/REDUCAO-CONSUMO-INJECOES.md, M2).
            atrasada.valor = { block: chosen.block, relPaths: chosen.relPaths }
            return atrasada.valor
          })
          .catch(() => atrasada.valor)
      }
    } else {
      this.activeMemorySelection = selectMemoriesWithTypeSafe(getCacheInfo().memoriesDir, outText, {
        // A escolha segura a primeira chamada ao modelo: mesmo teto do início.
        timeout: TYPESAFE_BLOCKING_TIMEOUT_MS
      })
        .catch(() => null)
        .then(async (selection) => {
          // O gate do memorista precisa saber o que o agente JÁ tinha em mãos
          // neste turno — é aqui, e só aqui, que a escolha e a conversa coexistem.
          // Grava sempre: turno sem seleção é LISTA VAZIA, não a lista do turno
          // anterior. Uma decisão atrasada não escreve por cima de uma mensagem
          // mais nova que já decidiu.
          if (selectionTurn === this.memorySelectionTurn) {
            recordUsedMemories(this.opts.convId, selection?.relPaths ?? [])
            await this.warnMemorySelectorDown(selectionTurn, selection)
            // Sem decisão: busca lexical pelo mesmo controle do "já enviado" da
            // conversa — o hook fica no histórico, a memória repetida não volta.
            if (!selection && selectionTurn === this.memorySelectionTurn) return chooseTurnMemories(getCacheInfo().memoriesDir, outText, this.injectedMemories, async () => null, this.opts.cwd)
          }
          if (!selection) return selection
          // Com decisão: a mesma escolha, mas pelo controle do "já enviada" (e com
          // as `sempre`) — o hook fica no histórico, e a memória repetida a cada
          // mensagem só gastava contexto. Decisão vazia continua vazia.
          const dir = getCacheInfo().memoriesDir
          return chooseTurnMemories(dir, outText, this.injectedMemories, async () => ({
            ...selection,
            entries: assembleMemories(dir, selection.relPaths, HAIKU_MEMORY_MAX, HAIKU_MEMORY_MAX_CHARS).entries
          }), this.opts.cwd)
        })
    }
    // Depois da escolha: a mensagem atual vai à parte na pergunta ao Haiku, não
    // repetida no resumo. Registrada nos dois modos — o usuário pode trocar.
    if (messageKind === 'normal') this.conversationDigest.add('user', text)
    const skilladoPronto = skilladoChoice
      ? await Promise.race([skilladoChoice, new Promise<null>((r) => setTimeout(() => r(null), ESPERA_SKILLADO_MS))])
      : null
    // As ligadas pelo usuário vão na hora, junto desta mensagem; a decisão do modelo, se chegou a tempo, também.
    const skilladoBloco = [messageKind === 'normal' ? this.skillado.consumirFixadas() : '', skilladoPronto?.bloco ?? ''].filter(Boolean).join('\n\n')
    this.skilladoTardio = ''
    // Chegou depois (o modelo leva ~4 s): a indicação entra pelo gancho nas próximas chamadas do agente,
    // só as linhas de indicação (o gancho é cortado em 10.000 caracteres).
    if (skilladoChoice && !skilladoPronto) {
      void skilladoChoice.then((r) => {
        if (selectionTurn === this.memorySelectionTurn && r.bloco && r.decisao) this.skilladoTardio = this.skillado.atrasada(r.decisao, r.bloco)
      })
    }
    if (skilladoChoice) this.timing?.mark('skillado')
    const promptParts = {
      stamp, memory: memoryCatalogUpdate, relevantMemory, skillado: skilladoBloco, skills: skillCatalogUpdate, projects: projectsCatalogUpdate, others: othersUpdate
    }
    const stamped = (body: string): string => composeUserPrompt(body, promptParts)

    // vision_fallback_router — the picked model can't see images (most Ollama
    // Cloud models are text-only): intercept BEFORE it ever reaches the SDK.
    // A one-off call to a multimodal Claude model turns the image into a
    // structured technical description, wrapped in [VISUAL_CONTEXT] and merged
    // into the text the main model actually receives. The image itself never
    // goes to the text-only model. Transparent: same conversation, same reply.
    if (images && images.length > 0 && !modelSupportsVision(this.opts.model)) {
      let merged: string
      try {
        const analysis = await describeImages(images, outText, claudeAccounts.envFor(this.opts.claudeAccountId))
        merged = mergeUserTextWithVisualContext(outText, analysis)
      } catch (err) {
        // Degrade without blocking the send: the model still gets the user's
        // text, plus a note explaining the image couldn't be read this time.
        merged = `${outText}\n\n[Observação do sistema: não foi possível analisar a(s) imagem(ns) anexada(s) automaticamente (${String(err)}). Responda com base apenas no texto acima.]`
      }
      if (this.dropStoppedSend(uuid, tookTurnCancel)) return
      this.beginTurn()
      this.contextCapture.sent(uuid, text, merged, promptParts, cancelNote, images.length, true, messageKind)
      await this.enqueueInput({
        type: 'user',
        message: { role: 'user', content: stamped(merged) },
        parent_tool_use_id: null,
        uuid
      } as SDKUserMessage, uuid)
      return
    }

    // With images, send a content-block array (image blocks first, then the
    // text) instead of a plain string — the native Anthropic image format.
    // Imagem posta no texto leva o rótulo `midia:N = nome` antes do bloco.
    let content: unknown = stamped(outText)
    if (images && images.length > 0) {
      const blocks: unknown[] = imageContentBlocks(images)
      // Antes o bloco de texto sumia quando a mensagem era só imagem; o carimbo
      // nunca é vazio, então agora ele sempre acompanha.
      blocks.push({ type: 'text', text: stamped(outText) })
      content = blocks
    }
    const msg: SDKUserMessage = {
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      uuid
    } as SDKUserMessage
    if (this.dropStoppedSend(uuid, tookTurnCancel)) return
    this.beginTurn()
    this.contextCapture.sent(uuid, text, outText, promptParts, cancelNote, images?.length ?? 0, false, messageKind)
    await this.enqueueInput(msg, uuid)
    this.timing?.mark('enqueued')
  }

  /**
   * O usuário parou esta mensagem durante o preparo (userStopFence.ts): ela não
   * chega ao CLI, o turno aberto no `send()` fecha e a próxima mensagem leva o
   * aviso — a nota de turno cancelado que esta tinha lido volta, senão a de "não chegou".
   */
  private dropStoppedSend(uuid: string, tookTurnCancel: boolean): boolean {
    if (!takeSendStopped(this.opts.convId, uuid)) return false
    this.canceledPending ||= tookTurnCancel
    this.canceledUnsent = !this.canceledPending
    logSession('stop-input-dropped', { convId: this.opts.convId })
    this.markTurnIdle()
    return true
  }

  /** Parada no handler do envio (index.ts), antes de chegar ao `send()`: a próxima leva o aviso. */
  noteSendStoppedEarly(): void {
    this.canceledUnsent = !this.canceledPending
  }

  /** `/compact` digitado: a mensagem crua, como turno próprio (ver send()). */
  private async sendCompactCommand(command: string, messageUuid?: string): Promise<void> {
    this.beginTurn()
    this.quotaRejected = false
    this.providerContinuation = false
    const uuid = messageUuid || randomUUID()
    this.submittedMessages.set(uuid, command.length > 500 ? `${command.slice(0, 500)}…` : command)
    if (this.submittedMessages.size > 100) {
      const oldest = this.submittedMessages.keys().next().value
      if (oldest) this.submittedMessages.delete(oldest)
    }
    this.contextCapture.sent(uuid, command, command, { stamp: '', memory: '', skills: '', projects: '', others: '' })
    await this.enqueueInput({
      type: 'user',
      message: { role: 'user', content: command },
      parent_tool_use_id: null,
      uuid
    } as SDKUserMessage, uuid)
  }

  /**
   * Botão "agora": põe a mensagem no turno em andamento, sem interromper (ver
   * injectNow.ts). Vai direto ao stream do SDK, fora da fila durável: ela não
   * abre turno nem gera `result` próprio. `false` quando não há turno (quem
   * chama manda pelo caminho normal) ou quando o modelo não vê a imagem.
   */
  injectNow(text: string, images?: ImageAttachment[], messageUuid?: string): boolean {
    if (!this.turnActive || this.disposed || !this.q) return false
    if (images && images.length > 0 && !modelSupportsVision(this.opts.model)) return false
    const uuid = messageUuid || randomUUID()
    this.submittedMessages.set(uuid, text.length > 500 ? `${text.slice(0, 500)}…` : text)
    this.markActivity()
    this.pushInput(buildInjectedMessage(text, images, uuid))
    return true
  }

  async waitForIdle(): Promise<void> {
    if (this.turnActive) await new Promise<void>((resolve) => this.idleWaiters.add(resolve))
    await this.handoffReady
  }

  /** Liga o reparo do espelho. 'started' só na transição (um aviso por queda,
   *  não um por lote descartado); `false` quando esta sessão não sabe reparar. */
  private startMirrorRepair(sessionId: string | null): 'started' | 'already' | false {
    if (!this.repairMirror || this.disposed) return false
    if (sessionId) this.mirrorRepairSessionId = sessionId
    this.mirrorRepair ??= new MirrorRepair({
      attempt: async () => {
        const target = this.mirrorRepairSessionId ?? this.watchedSessionId
        if (!target) throw new Error('Sessão sem id para reparar.')
        await this.repairMirror!(target, this.sessionTasksRoot)
      },
      onRestored: () => {
        this.mirrorFailed = false
        appRestart?.changed()
        this.emit({ kind: 'status', id: nextId(), text: mirrorRepairText.restored })
        this.emit({ kind: 'mirror-repair', state: 'restored' })
      },
      onGiveUp: (error) => {
        console.warn(`[session-store] reparo do espelho desistiu conversation=${this.opts.convId}:`, error)
        this.emit({ kind: 'error', id: nextId(), text: mirrorRepairText.gaveUp(error) })
      },
      onAttemptFailed: (error) =>
        console.warn(`[session-store] reparo do espelho falhou, nova tentativa agendada conversation=${this.opts.convId}:`, error)
    })
    // O espelho vivo ainda grava até o fim do turno: as tentativas automáticas
    // esperam por ele (um envio do usuário ainda pode tentar antes, via tryNow).
    const idle = this.turnActive ? new Promise<void>((resolve) => this.idleWaiters.add(resolve)) : undefined
    return this.mirrorRepair.begin(idle) ? 'started' : 'already'
  }

  /** A persistência voltou depois de uma queda: o reparo do espelho pendente
   *  tenta já em vez de esperar o backoff dele. */
  storageRestored(): void {
    if (!this.disposed) this.mirrorRepair?.kick()
  }

  async resumeAfterQuota(): Promise<string> {
    await this.waitForIdle()
    if (this.mirrorFailed && this.mirrorRepair?.pending) await this.mirrorRepair.tryNow(MIRROR_REPAIR_SEND_TIMEOUT_MS)
    if (this.mirrorFailed || !this.watchedSessionId) {
      throw new Error('Não foi possível verificar o histórico para trocar de provedor com segurança. A tarefa foi preservada.')
    }
    // Also verify abnormal iterator termination, which may have no SDK result.
    await this.onTurnDurable?.(this.watchedSessionId, this.mirrorFailed)
    return this.watchedSessionId
  }

  continuationState(): AgentContinuationState {
    return { approvedTools: [...this.approvedTools] }
  }

  /** `continuing` = a próxima mensagem continua a tarefa (troca no estouro).
   *  A troca de conta no fim do turno passa `false`: a próxima mensagem é do
   *  usuário e começa um turno novo, com o loop decidido do zero. */
  restoreContinuation(state: AgentContinuationState, continuing = true): void {
    this.approvedTools = new Set(state.approvedTools)
    this.providerContinuation = continuing
  }

  /** Há trabalho que a troca de processo mataria (tarefa em background, loop
   *  agendado, chamada autônoma sem prova de término)? */
  /** Falso depois que o iterador da query lançou ou acabou no meio de um turno, ou
   *  depois de um travamento definitivo: ninguém (confiável) lê mais as mensagens. */
  isAlive(): boolean {
    return !this.queryDied
  }

  hasBackgroundWork(): boolean {
    return (this.restartBackground ?? 0) > 0 || this.restartOpaqueCalls.size > 0
  }

  async interrupt(): Promise<AgentInterruptResult> {
    let ack = await this.requestInterrupt('O usuário parou o turno.', true)
    if (!ack) return { stillQueued: [] }
    // O Stop do usuário para TUDO: se o SDK disser que alguma mensagem sobreviveu
    // (ela ia começar logo depois), insiste até não sobrar nenhuma — antes o usuário
    // via "O Stop não cancelou tudo" e precisava clicar de novo.
    for (let i = 0; i < STOP_RETRY_MAX && ack.stillQueued.length > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, STOP_RETRY_GAP_MS))
      const again = await this.requestInterrupt('O usuário parou o turno.', true)
      if (again) ack = again
    }
    return {
      stillQueued: ack.stillQueued.map((messageId: string) => ({
        messageId,
        text: this.submittedMessages.get(messageId)
      }))
    }
  }

  /**
   * O corte do Scrum Master (scrum/scrumMaster.ts): interrompe o turno SEM as
   * marcas do Stop do usuário — nada de `canceledPending`, a próxima mensagem (a
   * cobrança) continua a tarefa em vez de descartá-la. `true`: havia turno e o
   * pedido saiu (com recibo ou sem ele a tempo).
   */
  async interruptForScrum(): Promise<boolean> {
    return (await this.requestInterrupt('O Scrum Master interrompeu o turno.', false)) !== null
  }

  /** Para UMA tarefa de fundo (backgroundTaskStop.ts): o turno e as outras seguem.
   *  False sem query ou se o SDK recusar; a linha some com o `background_tasks_changed`. */
  async stopTask(taskId: string): Promise<boolean> {
    const q = this.q
    if (!q) return false
    try {
      await q.stopTask(taskId)
      logSession('task-stop', { convId: this.opts.convId, taskId, threw: false })
      return true
    } catch (error) {
      logSession('task-stop', { convId: this.opts.convId, taskId, threw: true })
      console.warn(`[task-stop] conv=${this.opts.convId} task=${taskId}:`, error)
      return false
    }
  }

  /** Pede a interrupção ao CLI e solta as permissões. `null`: não havia turno para
   *  cancelar. `cancel`: o Stop do usuário (marca `canceledPending`). */
  private async requestInterrupt(reason: string, cancel: boolean): Promise<{ stillQueued: string[] } | null> {
    this.windowsControlScope.cancel()
    const q = this.q
    if (!q) {
      this.releasePendingPermissions(reason)
      return null
    }

    // O pedido sai ANTES do await e ANTES de soltar as permissões, nesta ordem
    // de propósito. Um turno parado num pedido de permissão não está rodando do
    // ponto de vista do CLI — ele está pendurado na promessa do `canUseTool`
    // deste processo, que o `interrupt()` sozinho não resolve. Soltar primeiro
    // daria ao modelo o resultado da ferramenta e ele emendaria a próxima
    // chamada antes de o abort chegar; soltar só depois do await trava, porque
    // o recibo não vem enquanto o CLI espera a permissão.
    const receipt = (async () => q.interrupt())().then(
      (value) => ({ ok: true as const, value: value as { still_queued?: string[] } | undefined }),
      () => ({ ok: false as const, value: undefined }) // fora de turno: não havia o que cancelar
    )
    this.releasePendingPermissions(reason)
    // Stop do usuário para tudo (userStopFence.ts): a mensagem parada não volta
    // pela fila durável e os subagentes e tarefas de fundo param junto.
    if (cancel) {
      this.stopFence.cancelInput(this.currentInputId)
      for (const taskId of this.stopFence.liveTasks()) void this.stopTask(taskId)
    }

    let timer: NodeJS.Timeout | undefined
    const ack = await Promise.race([
      receipt,
      new Promise<{ ok: 'timeout' }>((resolve) => {
        timer = setTimeout(() => resolve({ ok: 'timeout' }), INTERRUPT_ACK_TIMEOUT_MS)
        timer.unref?.()
      })
    ])
    if (timer) clearTimeout(timer)

    // Manual cancel: flag the conversation so the next message tells the model
    // to disregard the canceled request. Vale também quando o recibo não veio a
    // tempo — o pedido de interrupção foi enviado do mesmo jeito; só o `false`
    // (o CLI recusou porque não havia turno) é que não cancela nada.
    if (ack.ok === false) {
      // O CLI não tinha turno: nada foi parado, a mensagem segue com a fila normal.
      if (cancel) this.stopFence.cancelInput(null, true)
      return null
    }
    if (cancel) this.canceledPending = true
    const stillQueued = ack.ok === 'timeout' ? [] : ack.value?.still_queued ?? []
    // Nada sobreviveu: acabou aqui. Quando o Stop pega a mensagem ANTES de o
    // turno começar, o SDK a descarta e não emite `result` nenhum — sem isto,
    // `turnActive` ficava de pé para sempre e com ele o bloqueio de suspensão e
    // o "tem agente ocupado" do relançador. Se o CLI ainda estiver produzindo,
    // o primeiro sinal de vida religa o turno (mesmo autocorretor da tela).
    if (stillQueued.length === 0) this.markTurnIdle()
    return { stillQueued }
  }

  /** Solta toda permissão/pergunta pendente com uma NEGATIVA. Chamado pelo Stop:
   *  enquanto uma dessas promessas estiver de pé, o turno do CLI não termina —
   *  é o caso em que o botão parecia não fazer nada. */
  private releasePendingPermissions(reason: string): void {
    if (this.pendingPermissions.size === 0) return
    for (const [id, pending] of this.pendingPermissions) {
      clearTimeout(pending.timer)
      pending.resolve({ behavior: 'deny', message: reason })
      this.pendingPermissions.delete(id)
      this.questionCards.close(id, 'sem-resposta')
      this.onPermissionExpire(id) // fecha o modal: a pergunta morreu com o turno
    }
  }

  resolvePermission(res: PermissionResponse): void {
    const pending = this.pendingPermissions.get(res.id)
    if (!pending) return
    this.pendingPermissions.delete(res.id)
    clearTimeout(pending.timer) // user answered in time — cancel the auto-resolve
    if (pending.toolName === 'AskUserQuestion') this.questionCards.close(res.id, res.answers ? 'respondida' : 'dispensada', res.answers)
    // An answered AskUserQuestion: the user picked options. PermissionResult only
    // allows allow/deny, and we can't supply the tool's own structured output, so
    // we feed the answer back as a `deny` message — the model reads it and goes on.
    if (res.answers) {
      const lines = res.answers.map((a) => `- ${a.header || a.question}: ${a.selected.join(', ') || '(sem resposta)'}`)
      pending.resolve({
        behavior: 'deny',
        message: `${USER_ANSWERED_PREFIX}\n${lines.join('\n')}`
      })
      return
    }
    if (res.behavior === 'allow') {
      // "Sempre permitir" num destrutivo libera a ferramenta (Bash) para o resto,
      // nunca o próximo destrutivo: o gate destrutivo vem antes do approvedTools.
      if (res.always) this.approvedTools.add(pending.toolName)
      pending.resolve({ behavior: 'allow', updatedInput: pending.input })
    } else {
      pending.resolve({ behavior: 'deny', message: res.message ?? 'Denied by user.' })
    }
  }

  /** Toggle "allow all" while the session is running. */
  setBypass(on: boolean): void {
    this.bypassAll = on
    this.userBypass = on
    if (on) {
      // Auto-approve anything currently waiting on the user — EXCEPT an
      // AskUserQuestion, which still needs a real answer (it isn't a permission),
      // and the destructive cards that aren't shell commands (suporte remoto no PC
      // do cliente, cartão do 2Dev): quem decide esses é o técnico/o 2Dev.
      for (const [id, pending] of this.pendingPermissions) {
        if (pending.toolName === 'AskUserQuestion') continue
        if (pending.destructive && !destructiveCommandReason(pending.toolName, pending.input, this.opts.cwd)) continue
        clearTimeout(pending.timer)
        pending.resolve({ behavior: 'allow', updatedInput: pending.input })
        this.pendingPermissions.delete(id)
        this.onPermissionExpire(id) // fecha o modal: a tela não limpa mais a fila no fim do turno
      }
    }
  }

  /** Poll the SDK's experimental usage endpoint for the latest account-wide
   *  rate-limit snapshot (5h / weekly / etc.). Emits `rate-limit` events so the
   *  badge updates even when the backend did not push a `rate_limit_event` on
   *  its own. Safe to call at any time; failures are swallowed. */
  async refreshUsage(): Promise<void> {
    const q = this.q
    if (!q) return
    try {
      const usage = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()
      if (!usage.rate_limits_available || !usage.rate_limits) return
      const limits = usage.rate_limits
      const now = Date.now()
      const emitLimit = (
        type: RateLimitStatus['rateLimitType'],
        data: { utilization: number | null; resets_at: string | null } | null | undefined
      ): void => {
        if (!data) return
        const utilization = data.utilization
        const resetsAt = data.resets_at ? new Date(data.resets_at).getTime() : undefined
        if (utilization == null && resetsAt == null) return
        let status: RateLimitStatus['status'] = 'allowed'
        if (utilization != null) {
          if (utilization >= 100) status = 'rejected'
          else if (utilization >= 80) status = 'allowed_warning'
        }
        this.emit({
          kind: 'rate-limit',
          limits: {
            rateLimitType: type,
            status,
            utilization: utilization != null ? utilization / 100 : undefined,
            resetsAt,
            updatedAt: now
          }
        })
      }
      emitLimit('five_hour', limits.five_hour)
      emitLimit('seven_day', limits.seven_day)
      emitLimit('seven_day_opus', limits.seven_day_opus)
      emitLimit('seven_day_sonnet', limits.seven_day_sonnet)

      // Paid overage window — present only when enabled on the account.
      const extra = limits.extra_usage
      if (extra?.is_enabled) {
        const u = extra.utilization
        let status: RateLimitStatus['status'] = 'allowed'
        if (u != null) {
          if (u >= 100) status = 'rejected'
          else if (u >= 80) status = 'allowed_warning'
        }
        this.emit({
          kind: 'rate-limit',
          limits: {
            rateLimitType: 'overage',
            status,
            utilization: u != null ? u / 100 : undefined,
            updatedAt: now
          }
        })
      }
    } catch {
      /* best-effort: usage endpoint is experimental and may fail */
    }
  }

  /** Conversa Kimi: avisa UMA vez por sessão quando o roteador leva os
   *  auxiliares do CLI ao Kimi porque o Claude está sem cota/credencial. */
  private watchKimiAuxReserve(): void {
    if (this.stopKimiAuxWatch) return
    this.stopKimiAuxWatch = addKimiAuxListener((cliSessionId) => {
      if (this.kimiAuxWarned || !cliSessionId || cliSessionId !== this.cliSessionId) return
      this.kimiAuxWarned = true
      this.emit({ kind: 'status', id: nextId(), text: KIMI_AUX_RESERVE_NOTICE })
    })
  }

  /** O agente leu uma memória (Read na pasta de memórias): rótulo de que ela foi útil para o turno. */
  private notarLeituraDeMemoria(nome: string, input: unknown): void {
    if (nome !== 'Read') return
    const caminho = (input as { file_path?: unknown } | null)?.file_path
    if (typeof caminho !== 'string') return
    try {
      const dir = getCacheInfo().memoriesDir.replace(/\\/g, '/').toLowerCase()
      const arq = caminho.replace(/\\/g, '/')
      if (!arq.toLowerCase().startsWith(`${dir}/`)) return
      registrarDecisao({ tipo: 'rotulo.memoria-lida', convId: this.opts.convId, turnoId: this.ultimoTurnoId ?? undefined, dados: { memoria: arq.slice(dir.length + 1) } })
    } catch {
      // registro é só para medir
    }
  }

  dispose(): void {
    this.skillado.encerrar()
    if (this.disposed) return
    // As tarefas de segundo plano morrem com o CLI: o vigia não as espera mais.
    this.fundoAutoInst?.encerrar('a sessão do agente terminou; a tarefa terminou junto')
    const restartState = this.restartActivity()
    if (!restartState.busy && !restartState.unsafe) this.restartRegistration?.remove()
    else this.restartUncertain = true // Closing SDK is not proof detached work ended.
    this.disposed = true
    this.stopKimiAuxWatch?.()
    this.stopKimiAuxWatch = null
    this.contextCapture.dispose()
    presenceRemove(this, this.opts.convId)
    this.mirrorRepair?.dispose()
    // O registro de memórias usadas é do turno corrente desta conversa: some com
    // ela. O ordinal avança para que uma decisão ainda em voo não repovoe o
    // registro depois do fim — seria vazamento por conversa morta.
    this.memorySelectionTurn++
    this.activeMemorySelection = null
    this.memoriaAtrasada = null
    this.injectedMemories.reset()
    this.conversationDigest.reset()
    forgetUsedMemories(this.opts.convId)
    // Antes do resto: um intervalo sobrevivendo à sessão emitiria evento de uma
    // conversa que já não existe.
    if (this.stallTimer) clearInterval(this.stallTimer)
    this.stallTimer = undefined
    this.windowsControlScope.cancel()
    this.suporteLigacao?.desligar()
    this.suporteLigacao = null
    this.stopTaskWatch?.()
    this.stopTaskWatch = null
    for (const [id, pending] of this.pendingPermissions) {
      clearTimeout(pending.timer)
      pending.resolve({ behavior: 'deny', message: 'Agent session was closed before permission was granted.' })
      this.questionCards.close(id, 'sem-resposta')
      this.onPermissionExpire(id)
    }
    this.pendingPermissions.clear()
    this.q?.close()
    this.q = null
    this.input.close()
    this.markTurnIdle()
  }

  /**
   * Point the task watcher at this sdk session and push its CURRENT list right
   * away. Called on every `system/init` — including the one a resume produces —
   * so a chat reopened after the app (or the machine) was restarted shows the
   * real progress instead of the snapshot it happened to see last time.
   */
  private syncTasks(sessionId: string): void {
    if (this.watchedSessionId === sessionId && this.stopTaskWatch) return
    this.stopTaskWatch?.()
    this.watchedSessionId = sessionId
    const list = this.taskList()
    const items = readSessionTasks(sessionId, this.sessionTasksRoot)
    if (items) this.emit({ kind: 'task-list', items, list })
    this.stopTaskWatch = watchSessionTasks(
      sessionId,
      (tasks) => this.emit({ kind: 'task-list', items: tasks, list }),
      this.sessionTasksRoot
    )
  }

  /** A lista de tarefas que o watcher lê (sessão + PC + pasta do CLI): o quadro separa os cartões por ela. */
  private taskList(): string | undefined {
    return this.watchedSessionId ? taskListKey(this.watchedSessionId, hostname(), this.sessionTasksRoot ?? '') : undefined
  }

  // ---- internals ----

  private readMemoryCatalogSnapshot(memoriesDir: string = getCacheInfo().memoriesDir): MemoryCatalogSnapshot {
    return createMemoryCatalogSnapshot(memoriesDir)
  }

  /**
   * Recreate host-owned context at the two documented request boundaries. This
   * is deliberately independent from the persisted SDK user messages: hooks
   * provide the full current docs block to Claude, the Codex proxy and Ollama
   * through the same Agent SDK request path without bloating history.
   */
  private async buildLiveRequestContext(): Promise<{ docs: string; memory: string; docsKey: string }> {
    let memory = ''
    try {
      // Do not inject the memory index here: this runs for every provider
      // request. The selector is capped and redacts vault references/secrets.
      //
      // A decisão do TypeSafe, quando existe, é soberana: `''` significa "este
      // turno não precisa de memória nenhuma" e nada é injetado. Só a AUSÊNCIA
      // de decisão (`null` — desligado, sem chave, timeout, erro) volta ao
      // caminho lexical de sempre.
      // Escolha atrasada (P36): lê o que já chegou, sem segurar a chamada do agente.
      const selected = this.memoriaAtrasada ? this.memoriaAtrasada.valor : this.activeMemorySelection ? await this.activeMemorySelection : null
      // `selected?.block` preserva a distinção: `''` (decidiu zero) NÃO aciona o
      // `??`; só a ausência de decisão (`null`) cai no caminho lexical.
      memory = selected?.block ?? buildDynamicMemoryContext(getCacheInfo().memoriesDir, this.activeMemoryQuery, false)
      if (this.skilladoTardio) memory = [this.skilladoTardio, memory].filter(Boolean).join('\n\n')
    } catch {
      // Memory recall is optional context; docs and the user request still run.
    }

    // Docs e memória vão juntos num `additionalContext`, que o CLI corta em
    // 10.000 caracteres: o bloco de docs fica com o que sobra (docsBudgetFor).
    // `docsKey` é o bloco no orçamento cheio: não muda quando só o tamanho da memória muda, então serve para
    // saber se os DOCS mudaram (docsParaEntrega). Só custa uma leitura a mais quando o orçamento é menor.
    let docs: string
    let docsKey: string
    try {
      const budget = docsBudgetFor(memory)
      docsKey = await buildProjectOutline(this.opts.cwd, MAX_DOCS_CONTEXT_BYTES)
      docs = budget >= MAX_DOCS_CONTEXT_BYTES ? docsKey : await buildProjectOutline(this.opts.cwd, budget)
    } catch {
      docs = '[PROJECT_DOCS_CONTEXT]\ndocs/ [context unavailable for this request]\n[/PROJECT_DOCS_CONTEXT]'
      docsKey = docs
    }
    return { docs, memory, docsKey }
  }

  /**
   * O que o gancho entrega: os docs só quando mudaram desde a última entrega. O que o gancho devolve fica
   * gravado no histórico (o transcript guarda `hook_additional_context`), então reenviar os mesmos ~9 KiB a
   * cada mensagem só empilha contexto (docs/REDUCAO-CONSUMO-INJECOES.md, M5). Compactar zera a chave.
   */
  private docsParaEntrega(parts: { docs: string; memory: string; docsKey: string }): { docs: string; memory: string } {
    if (parts.docsKey === this.lastDocsKey) return { docs: '', memory: parts.memory }
    this.lastDocsKey = parts.docsKey
    return { docs: parts.docs, memory: parts.memory }
  }

  /**
   * Avisa que o turno perdeu o seletor de memória e caiu na busca lexical.
   *
   * Sem isto a degradação é INVISÍVEL: a abertura da conversa já suprimiu o
   * catálogo por haver chave, e quando a decisão não vem o turno roda com
   * excertos lexicais sem que nada apareça na tela — só um `console.error` que
   * ninguém lê. O usuário precisa saber que a memória daquele turno foi montada
   * por outro critério.
   *
   * `null` também é o estado normal de quem não configurou o recurso, e ali não
   * há nada a anunciar: por isso o aviso depende de o seletor estar ATIVO.
   * Uma nota por turno, e nenhuma para uma mensagem que já foi superada por
   * outra mais nova (mesma guarda do ordinal que protege `recordUsedMemories`).
   */
  private async warnMemorySelectorDown(selectionTurn: number, selection: MemorySelection | null): Promise<void> {
    if (selection !== null) return
    try {
      if (!(await memorySelectorUsesTypeSafe())) return
    } catch {
      return
    }
    if (selectionTurn !== this.memorySelectionTurn || this.disposed) return
    this.emit({
      kind: 'status',
      id: nextId(),
      text: 'Memória: decisão indisponível neste turno — usando busca local nas memórias.'
    })
  }

  private async refreshMemoriesIfChanged(): Promise<string> {
    // Com o seletor no ar, o catálogo inteiro não vai ao prompt: mandar os 227
    // cabeçalhos aqui anularia o objetivo de só o escolhido aparecer. As versões
    // ficam deliberadamente sem atualizar — se o usuário desligar o recurso no
    // meio da conversa, o próximo despacho vê a divergência e entrega o catálogo
    // completo de uma vez.
    if (await memorySelectorUsesTypeSafe()) return ''
    const memoriesDir = getCacheInfo().memoriesDir
    const filesystemVersion = memoryCatalogFilesystemVersion(memoriesDir)
    if (filesystemVersion === this.memoryFilesystemVersion) return ''

    const snapshot = this.readMemoryCatalogSnapshot(memoriesDir)
    this.memoryFilesystemVersion = snapshot.filesystemVersion
    if (snapshot.version === this.memoryCatalogVersion) return ''

    this.memoryCatalogVersion = snapshot.version
    // Só a diferença do índice (docs/REDUCAO-CONSUMO-INJECOES.md, M1); sem base, o catálogo inteiro.
    const update = renderMemoryCatalogUpdate(snapshot, this.memoryCatalogLines)
    this.memoryCatalogLines = memoryCatalogIndexLines(snapshot)
    return update
  }

  /**
   * The list of every project folder with at least one conversation on this
   * machine (name + absolute path) — so the model knows these are real local
   * projects, not remote/hypothetical ones, and can act on one named by the
   * user without being told the path. Same "only when it changes" rule as
   * memory/skills: recomputed before every dispatch, but only returned (and
   * so only added to history) when the set of projects actually changed.
   *
   * Read failures (storage offline, still booting) degrade to no update —
   * this is a convenience, not something worth blocking the turn over.
   */
  private async refreshProjectsIfChanged(): Promise<string> {
    let projects: ProjectConversationCount[]
    try {
      projects = await storageLifecycle.repository().countConversationsByProject()
    } catch {
      return ''
    }

    const sorted = [...projects].sort((a, b) => a.cwd.localeCompare(b.cwd))
    const version = sorted.map((p) => p.cwd).join('\u001f')
    if (version === this.projectsCatalogVersion) return ''
    this.projectsCatalogVersion = version

    if (sorted.length === 0) return ''
    const lines = sorted.map((p) => `- ${basename(p.cwd)} — ${p.cwd}`).join('\n')
    return `[PROJECTS_ON_THIS_MACHINE]
Every project folder Agent Code has a conversation with, on THIS machine — real local
folders, not remote or hypothetical ones. The user may refer to one by name ("abre o
outro projeto", "olha no <nome>") without giving the path.

${lines}
[/PROJECTS_ON_THIS_MACHINE]`
  }

  /**
   * [OUTRAS_CONVERSAS] desta mensagem (crossConversation.ts). Os agentes
   * trabalhando agora vão SEMPRE — é o retrato deste instante. Os assuntos
   * recentes só quando mudam, pela mesma regra dos catálogos: o que já foi dito
   * continua no histórico, e repetir a lista a cada mensagem só engorda o contexto.
   * Falha de leitura degrada para "sem assuntos", nunca segura o envio.
   */
  /** Histórico recente (recentHistory.ts), só se ligado nas Configurações e só na 1ª mensagem da sessão.
   *  Falha de leitura vira "nada", nunca segura o envio. */
  private async recentHistoryOnce(): Promise<string> {
    if (this.recentHistorySent) return ''
    this.recentHistorySent = true
    if (loadConfig().historicoRecenteLigado !== true) return ''
    return Promise.resolve()
      .then(() => loadRecentHistory(storageLifecycle.repository(), this.opts.convId))
      .catch(() => '')
  }

  private async crossConversationContext(): Promise<string> {
    const topics = await recentTopics(() => storageLifecycle.repository()).catch(() => [])
    const workingNow = renderWorkingNow(this.opts.convId, this.opts.cwd, presenceSnapshot(), topics)
    let topicsBlock = renderTopics(this.opts.convId, topics, this.opts.cwd)
    if (topicsBlock === this.crossTopicsVersion) topicsBlock = ''
    else this.crossTopicsVersion = topicsBlock
    return renderCrossConversation(workingNow, topicsBlock)
  }

  /** De quem é o pedido: id do subagente e, se o app o viu nascer, a cadeia ("executor › general-purpose"). */
  private agentOrigin(agentId?: string): Pick<PermissionRequest, 'agentId' | 'agentLabel'> {
    if (!agentId) return {}
    const agentLabel = this.agentTasks.origin(agentId)
    return { agentId, ...(agentLabel ? { agentLabel } : {}) }
  }

  private handlePermission(
    toolName: string,
    input: Record<string, unknown>,
    /** `undefined` quando quem chama é o agente principal; id do subagente quando é um filho. */
    agentId?: string
  ): Promise<PermissionResult> {
    // Agent Manager: allowlist de ferramentas, antes de tudo (inclusive do
    // reinício e do "Permitir tudo"). O hook PreToolUse já nega o mesmo; aqui é
    // a segunda porta, para o caso de a chamada chegar ao gate sem passar nele.
    const planningDenial = planningToolDenial(this.opts, toolName)
    if (planningDenial) return Promise.resolve({ behavior: 'deny', message: planningDenial })
    if (toolName === 'mcp__app__app_restart' && this.restartRegistration && !this.disposed) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    // Chamar o usuário só mostra um HTML do próprio projeto (validado no handler): sem pergunta.
    if (toolName === OFFICE_CALL_TOOL && !this.disposed && !appRestart?.reserved) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    if (appRestart?.reserved) return Promise.resolve({ behavior: 'deny', message: 'Reinício reservado; finalize o turno.' })
    if (this.disposed) {
      return Promise.resolve({ behavior: 'deny', message: 'Agent session is closed.' })
    }
    // AskUserQuestion is NOT a permission — it's a question that needs an answer.
    // Always route it to our interactive UI (even with "allow all" on: you can't
    // auto-answer a question), and feed the user's pick back via resolvePermission.
    if (toolName === 'AskUserQuestion') {
      const questions = parseAskQuestions(input)
      const verdict = this.handoffQuestionVerdict(questions)
      if (verdict !== null) return Promise.resolve({ behavior: 'deny', message: verdict })
      const id = nextId()
      const deadline = Date.now() + PERMISSION_TIMEOUT_MS
      // O cartão no chat (PC, celular, histórico) e o pedido pendente (fila, Central, avisos).
      this.questionCards.ask(id, questions, { deadline, ...this.agentOrigin(agentId) })
      this.askPermission({
        id,
        toolName,
        input,
        questions,
        deadline,
        ...this.agentOrigin(agentId)
      })
      return new Promise<PermissionResult>((resolve) => this.registerPending(id, toolName, input, resolve))
    }
    if (toolName === 'Skill') {
      const skill = typeof input.skill === 'string' ? input.skill : typeof input.name === 'string' ? input.name : ''
      // Planejamento, ANTES do bypassAll: o Agent Manager não roda skill de
      // execução/replanejamento, e o handoff não replaneja no primeiro turno.
      const planningSkillDenial = sessionSkillDenial(this.opts, skill, this.handoffFirstTurnDone)
      if (planningSkillDenial) return Promise.resolve({ behavior: 'deny', message: planningSkillDenial })
      if (/^(?:[^:]+:)?loop$/iu.test(skill.trim())) {
        return Promise.resolve({ behavior: 'deny', message: 'A skill /loop não está disponível: o modo Loop foi removido do Agent Code.' })
      }
    }
    // O recurso Loop foi removido do app: o agendamento (ScheduleWakeup) e a skill
    // /loop não rodam mais, com ou sem 'Permitir tudo'.
    if (toolName === 'ScheduleWakeup') {
      return Promise.resolve({ behavior: 'deny', message: 'ScheduleWakeup não está disponível: o modo Loop foi removido do Agent Code.' })
    }
    // O cron nativo do CLI some com a sessão e não aparece na bolinha de tarefas
    // da conversa: agenda do usuário é sempre pelo MCP `avisos` do app.
    if (toolName === 'CronCreate') {
      return Promise.resolve({ behavior: 'deny', message: CRON_CREATE_DENIAL })
    }
    // Windows control has its own high-risk master gate. "Permitir tudo" must
    // never bypass it; enabling the dedicated toggle is the explicit grant.
    if (toolName.startsWith('mcp__windows__')) {
      if (loadConfig().windowsControlEnabled !== true) {
        return Promise.resolve({
          behavior: 'deny',
          message: mensagemControleDesativado(process.platform)
        })
      }
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    // Chrome do usuário: toggle próprio que "Permitir tudo" não atravessa;
    // leitura liberada, escrita segue o fluxo normal (null).
    const chrome = chromeGateDecision(toolName, loadConfig().chromeControlEnabled)
    if (chrome === 'deny') return Promise.resolve({ behavior: 'deny', message: CHROME_DISABLED_MESSAGE })
    if (chrome === 'allow') return Promise.resolve({ behavior: 'allow', updatedInput: input })
    // Suporte remoto: interruptor próprio que "Permitir tudo" não atravessa; leitura (lista
    // fixa no app) liberada; o que estraga ou derruba o PC do cliente vai ao técnico sempre;
    // o resto segue o fluxo normal (null).
    const remoto = remotoGateDecision(toolName, input, loadConfig().suporteRemotoEnabled)
    if (remoto?.decisao === 'negar') return Promise.resolve({ behavior: 'deny', message: remoto.mensagem })
    if (remoto?.decisao === 'liberar') return Promise.resolve({ behavior: 'allow', updatedInput: input })
    if (remoto?.decisao === 'perguntar') {
      const id = nextId()
      this.askPermission({ id, toolName, input, deadline: Date.now() + PERMISSION_TIMEOUT_MS })
      return new Promise<PermissionResult>((resolve) => this.registerPending(id, toolName, input, resolve, true))
    }
    // Checked BEFORE bypassAll: whether MEMORY.md matches the database must not
    // depend on the permission toggle. Reading the folder stays allowed.
    const memoryDenial = memoryWriteDenial(getCacheInfo().memoriesDir, toolName, input)
    if (memoryDenial) return Promise.resolve({ behavior: 'deny', message: memoryDenial })
    // Só o "Permitir tudo" explícito do usuário dispensa o escopo da tarefa,
    // inclusive fora do projeto; bypassAll do handoff não é essa autorização.
    // sessionWriteScopes mantém o sandbox do planejamento mesmo com userBypass.
    const scopeDenial = writeScopeDenial(sessionWriteScopes(this.opts, this.userBypass ? [] : this.activeScopedTasks(agentId ?? null)), toolName, input)
    if (scopeDenial) return Promise.resolve({ behavior: 'deny', message: scopeDenial })
    // O servidor MCP não recebe o agentID; o gate sim, e roda imediatamente
    // antes da ferramenta. É aqui que se sabe a quem o escopo vai pertencer.
    if (toolName === 'mcp__tasks__task_claim') this.claimingAgent = agentId ?? null
    // The memory tools are the sanctioned replacement for the blocked direct
    // writes, and they only touch the user's own memory store — prompting for
    // each one would just train the user to click through. The vault switch in
    // Configurações, not this gate, is what authorizes reading a secret.
    if (toolName.startsWith('mcp__memory__') || this.skills.ownsTool(toolName)) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    // O registro de tarefas é contabilidade interna do time de agentes: só
    // escreve no banco do próprio app, nunca no projeto. Lease, fence e máquina
    // de estados são impostos pelo repositório, não por um clique do usuário —
    // um modal aqui só ensinaria a clicar sem ler. As entrega_* da conversa de
    // handoff, pelo mesmo motivo: só gravam a estimativa do agente no banco.
    // As aviso_* idem: só gravam a tarefa da própria conversa no banco do app.
    // As fundo_* idem: só gravam o registro de trabalho em segundo plano do app.
    // Ligar o rea só disponibiliza as ferramentas dele (que seguem pedindo permissão).
    // A sugestão de Planejamento e a pergunta que não trava só mostram um cartão: perguntar antes seria perguntar duas vezes.
    if (toolName === `mcp__app__${ENABLE_REA_TOOL}` || toolName === `mcp__app__${ENABLE_ANDROID_TOOL}` || toolName === PLAN_SUGGEST_TOOL_FULL || toolName === `mcp__app__${ASK_FREE_TOOL}`) return Promise.resolve({ behavior: 'allow', updatedInput: input })
    if (toolName.startsWith('mcp__tasks__') || toolName.startsWith('mcp__avisos__') || toolName.startsWith('mcp__fundo__') || entregaToolAutoAllowed(this.opts, toolName)) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    // As plan_* do Agent Manager só gravam pelo planningStore (validação, rev,
    // caminho preso na pasta do planejamento) — mesmo motivo das de memória e tarefas.
    if (this.opts.planning && toolName.startsWith('mcp__planning__')) {
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    // 2Dev: ANTES do destrutivo e do bypassAll — quem decide é o 2Dev, a cada chamada.
    if (toolName.startsWith(PREFIXO_2DEV)) return this.ponte2devPermission(toolName, input, agentId)
    // Comando destrutivo (lista fixa em tasks/destructiveCommand.ts) vai ao
    // usuário com o prazo normal, ANTES do bypassAll e do "sempre permitir", em
    // TODA sessão — exceto com o "Permitir tudo" do usuário ligado: ele pediu
    // (05/12/2026) que permitir tudo seja tudo, sem o agente parar esperando
    // (ex.: `gh release upload` que ele mesmo mandou publicar). O handoff
    // "permitir tudo, exceto destrutivo" continua perguntando.
    if (!this.userBypass && destructiveCommandReason(toolName, input, this.opts.cwd)) {
      const id = nextId()
      this.askPermission({ id, toolName, input, deadline: Date.now() + PERMISSION_TIMEOUT_MS, ...this.agentOrigin(agentId) })
      return new Promise<PermissionResult>((resolve) => this.registerPending(id, toolName, input, resolve, true))
    }
    // No Agent Manager, o Bash só é liberado pelo "Permitir tudo": sem ele, vai
    // ao usuário a cada comando (nem "sempre permitir" nem lista de leitura o
    // liberam). O que escreve fora do _sandbox já foi negado acima, sem perguntar.
    if (
      this.bypassAll ||
      (!planningRequiresBashApproval(this.opts, toolName) &&
        (READ_ONLY.has(toolName) ||
          toolName.startsWith('mcp__browser__') ||
          ANDROID_AUTO.has(toolName) ||
          this.approvedTools.has(toolName)))
    ) {
      // IMPORTANT: an "allow" result MUST echo the tool input back as `updatedInput`.
      // The CLI runs the tool with whatever `updatedInput` it receives; omitting it
      // runs the tool with empty input, which then fails its own schema validation
      // ("erro de validação interno") for anything that isn't read-only.
      return Promise.resolve({ behavior: 'allow', updatedInput: input })
    }
    const id = nextId()
    this.askPermission({ id, toolName, input, deadline: Date.now() + PERMISSION_TIMEOUT_MS, ...this.agentOrigin(agentId) })
    return new Promise<PermissionResult>((resolve) => this.registerPending(id, toolName, input, resolve))
  }

  /** Gate `mcp__2dev__*` (ponte2dev/gate.ts): o 2Dev permite, nega ou pede o cartão.
   *  O cartão é pendente "destrutivo": nem "Permitir tudo" nem "sempre permitir" o resolvem. */
  private async ponte2devPermission(toolName: string, input: Record<string, unknown>, agentId?: string): Promise<PermissionResult> {
    const ponte = this.ponte2dev
    if (!ponte) return { behavior: 'deny', message: MSG_SEM_PONTE }
    const d = await decidirPermissao2dev(toolName, input, { ponte, conversa: this.opts.convId })
    if (this.disposed) return { behavior: 'deny', message: 'Agent session is closed.' }
    if (d.tipo === 'permitir') return { behavior: 'allow', updatedInput: input }
    if (d.tipo === 'negar') return { behavior: 'deny', message: d.mensagem }
    const id = nextId()
    this.askPermission({ id, toolName, input: d.exibir, deadline: Date.now() + PERMISSION_TIMEOUT_MS, ...this.agentOrigin(agentId) })
    return new Promise<PermissionResult>((resolve) =>
      this.registerPending(id, toolName, input, responderCartao2dev(ponte, d.chave, input, resolve), true)
    )
  }

  /** Conversa de handoff com política "perguntas: nenhuma"/"só o que listar": a
   *  recomendada decide, sem recomendada o modelo decide pelos cards; só pergunta
   *  destrutiva (ou da lista) vai ao usuário. Devolve o que o modelo recebe quando o
   *  app decide ou recusa; null = a pergunta vai ao usuário (também fora do handoff). */
  private handoffQuestionVerdict(questions: AskQuestion[]): string | null {
    const decision = decideHandoffQuestion(this.handoffAutonomy, questions)
    if (decision.kind === 'deny') return decision.message
    if (decision.kind !== 'answer') return null
    for (const pick of decision.picks) {
      const line = decidedAloneLine(pick)
      this.emit({ kind: 'status', id: nextId(), text: line })
      publishHandoffNotice(this.opts.convId, 'decisao', line)
    }
    return decidedAloneMessage(decision.picks)
  }

  /** `app_perguntar`: o cartão aparece e a ferramenta volta na hora (questionCards.ts). */
  private askFree(questions: AskQuestion[]): { ok: boolean; text: string } {
    const verdict = this.handoffQuestionVerdict(questions)
    if (verdict !== null) return { ok: false, text: verdict }
    const card = abrirPerguntaLivre(questions)
    this.emit(card)
    return {
      ok: true,
      text: `Pergunta registrada (${card.id}) no chat do usuário. Siga trabalhando com a opção padrão; a resposta chega depois como mensagem do usuário começando com "${RESPOSTA_LIVRE_PREFIXO}".`
    }
  }

  /** Track a pending request and arm its auto-resolve timer. */
  private registerPending(
    id: string,
    toolName: string,
    input: Record<string, unknown>,
    resolve: (r: PermissionResult) => void,
    destructive = false
  ): void {
    this.pendingPermissions.set(id, { toolName, input, resolve, timer: this.armExpiry(id), ...(destructive ? { destructive } : {}) })
  }

  private armExpiry(id: string): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => this.expirePermission(id), PERMISSION_TIMEOUT_MS)
    // Don't let a pending prompt keep the process alive (e.g. on quit).
    timer.unref?.()
    return timer
  }

  /** Pergunta (AskUserQuestion) minimizada espera sem prazo — o usuário só a
   *  deixou para depois; reaberta ou tocada no modal, ganha o prazo inteiro de
   *  novo. Devolve o novo deadline (null: pausada, ou não é uma pergunta pendente). */
  holdQuestion(id: string, paused: boolean): number | null {
    const pending = this.pendingPermissions.get(id)
    if (!pending || pending.toolName !== 'AskUserQuestion') return null
    clearTimeout(pending.timer)
    pending.timer = paused ? undefined : this.armExpiry(id)
    const deadline = paused ? null : Date.now() + PERMISSION_TIMEOUT_MS
    this.questionCards.renew(id, deadline)
    return deadline
  }

  /** No answer in time: a question proceeds (model told nobody answered); a tool
   *  permission auto-denies. Either way, tell the renderer to close the modal. */
  private expirePermission(id: string): void {
    const pending = this.pendingPermissions.get(id)
    if (!pending) return
    this.pendingPermissions.delete(id)
    clearTimeout(pending.timer)
    this.questionCards.close(id, 'sem-resposta')
    if (pending.toolName === 'AskUserQuestion') {
      pending.resolve({
        behavior: 'deny',
        message:
          'O usuário não respondeu em 7 minutos. Siga sem a resposta dele: assuma a opção mais sensata e continue a tarefa.'
      })
    } else {
      pending.resolve({
        behavior: 'deny',
        message:
          'Sem resposta do usuário (tempo de 7 minutos esgotado). A ferramenta NÃO foi autorizada; siga sem executá-la.'
      })
    }
    this.onPermissionExpire(id)
  }

  private handleMessage(message: SDKMessage): void {
    // Toda mensagem do SDK é sinal de vida — inclusive um delta de streaming,
    // que é o que mantém um turno longo e saudável fora do estado "travado".
    this.markActivity()
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') {
          this.timing?.mark('cliInit')
          this.restartInitializing = false
          this.sdkInitSeen = true
          if (typeof message.session_id === 'string') this.cliSessionId = message.session_id
          if (Array.isArray(message.skills)) this.skills.rememberNative(message.skills)
          // O processo do CLI acabou de subir: só conhece as tarefas em background que
          // ele mesmo lançar, e essas chegam pelo `background_tasks_changed`. Vale
          // também para a conversa retomada — antes ela ficava "background
          // desconhecido" até um snapshot que podia nunca vir, e travava o reinício.
          // O `init` chega a CADA turno (sdk.d.ts: "at the start of each turn"); só o
          // primeiro de cada processo zera a lista. Zerar em todo turno apagava da tela
          // os subagentes que seguiam rodando assim que o usuário mandava outra mensagem.
          const processStarted = this.backgroundResetFor !== this.q
          this.backgroundResetFor = this.q
          if (processStarted && !this.restartUncertain && !this.restartDetachedPending && this.restartDetachedCalls.size === 0) this.restartBackground = 0
          // O esforço com que a sessão subiu (o mesmo que foi ao SDK): com o
          // esforço gravado em Automático, é o que o seletor mostra em uso.
          const effort = sdkEffort(this.opts.model, this.opts.effort)
          const initModel = typeof message.model === 'string' ? message.model.trim() : ''
          if (initModel && !isAutoModel(initModel)) this.sessionModel = initModel
          this.emit({
            kind: 'system',
            sessionId: message.session_id,
            model: message.model,
            cwd: message.cwd,
            tools: message.tools,
            ...(effort ? { effort } : {})
          })
          // The level event is not emitted at process startup. Reset explicitly
          // so a resumed/restarted session never leaves stale tasks in the UI.
          if (processStarted) this.emit({ kind: 'background-tasks', tasks: [] })
          // Re-sync the plan card with the CLI's own task files: TaskCreate/
          // TaskUpdate events only describe changes, so everything that happened
          // while this app wasn't listening would otherwise stay invisible.
          this.syncTasks(message.session_id)
        } else if ((message as { subtype?: string }).subtype === 'mirror_error') {
          this.mirrorFailed = true
          const mirrorError = message as unknown as { error?: string; key?: { sessionId?: string; subpath?: string } }
          console.warn(
            `[session-store] mirror_error conversation=${this.opts.convId} session=${mirrorError.key?.sessionId ?? '?'}` +
              (mirrorError.key?.subpath ? ` subpath=${mirrorError.key.subpath}` : '') +
              `: ${mirrorError.error ?? '(sem detalhe)'}`
          )
          // Recuperável: o lote descartado está no transcript local. Aviso como
          // `status` — um `error` no meio do turno o encerraria na tela. A sessão
          // segue: só a retomada pelo banco espera o espelho verificado.
          const repair = this.startMirrorRepair(mirrorError.key?.sessionId ?? this.watchedSessionId)
          if (repair === 'started') this.emit({ kind: 'status', id: nextId(), text: mirrorRepairText.started(mirrorError.error) })
          if (repair !== false) break
          this.emit({ kind: 'status', id: nextId(), text: mirrorRepairText.unrepairable(mirrorError.error) })
        } else if ((message as { subtype?: string }).subtype === 'compact_boundary') {
          // A compactação resume o que já foi entregue: o próximo lote de
          // ferramentas volta a mandar o contexto vivo inteiro. O resumo também
          // não guarda o texto das memórias: a próxima mensagem as manda de novo.
          this.lastLiveContext = null
          this.lastDocsKey = null
          this.injectedMemories.reset()
          this.stageCompaction?.compacted()
          // A linha viva vira a de resultado logo abaixo (o status nulo já a apaga).
          this.setCompacting(false)
          // The CLI already knows how to compact (manual `/compact` or automatic
          // when the context window fills up) — it rewrites its own transcript
          // and keeps going. This app only translates that into a visible line,
          // like the real Claude Code CLI shows "Conversation compacted".
          const meta = (message as unknown as {
            compact_metadata?: { trigger?: 'manual' | 'auto'; pre_tokens?: number; post_tokens?: number }
          }).compact_metadata
          const trigger = meta?.trigger === 'auto' ? 'automática (contexto cheio)' : 'manual'
          // A barra de contexto mostra o tamanho já compactado, sem esperar a próxima resposta.
          if (typeof meta?.post_tokens === 'number') this.lastContextTokens = meta.post_tokens
          const savings =
            typeof meta?.pre_tokens === 'number' && typeof meta?.post_tokens === 'number'
              ? ` — ${meta.pre_tokens.toLocaleString('pt-BR')} → ${meta.post_tokens.toLocaleString('pt-BR')} tokens`
              : ''
          this.emit({
            kind: 'status',
            id: nextId(),
            text: `Conversa compactada (${trigger})${savings}`
          })
        } else if ((message as { subtype?: string }).subtype === 'status') {
          // Compactação ao vivo (shared/compacting.ts): 'compacting' acende a
          // linha viva; o status nulo apaga, com a nota se falhou.
          const compact = readCompactStatus(message)
          if (compact?.phase === 'start') this.setCompacting(true)
          else if (compact?.phase === 'end') {
            this.setCompacting(false)
            if (compact.failed) this.emit({ kind: 'status', id: nextId(), text: compactFailedText(compact.error) })
          }
        } else if ((message as { subtype?: string }).subtype === 'background_tasks_changed') {
          const tasks = (message as unknown as {
            tasks: Array<{ task_id: string; task_type: string; description: string }>
          }).tasks
          this.restartBackground = Array.isArray(tasks) ? tasks.length : null
          // A contagem do SDK passa a valer pelo comando em segundo plano lançado.
          if (Array.isArray(tasks)) {
            this.restartDetachedPending = false
            this.stopFence.noteBackground(tasks.map((task) => task.task_id).filter((id): id is string => typeof id === 'string' && id.length > 0))
          }
          appRestart?.changed()
          this.emit({
            kind: 'background-tasks',
            tasks: tasks.map((task) => ({
              id: task.task_id,
              type: task.task_type,
              description: task.description
            }))
          })
        } else if ((message as { subtype?: string }).subtype === 'api_retry') {
          // O CLI vai tentar a chamada de novo depois de uma espera (cliNotices.ts):
          // a faixa mostra o motivo e o prazo, e o watchdog não acusa a espera.
          const retry = apiRetryFrom(message, Date.now())
          if (retry && this.turnActive) this.setApiRetry(retry)
        } else if (
          (message as { subtype?: string }).subtype === 'permission_denied' ||
          (message as { subtype?: string }).subtype === 'informational' ||
          (message as { subtype?: string }).subtype === 'notification'
        ) {
          this.emitCliNotice(message)
        } else if ((message as { subtype?: string }).subtype === 'model_refusal_fallback') {
          this.applyRefusalFallback(message)
        } else if ((message as { subtype?: string }).subtype === 'model_refusal_no_fallback') {
          // Recusou sem refazer: o erro do turno já aparece na tela — só o registro.
          const original = (message as { original_model?: unknown }).original_model
          logSession('model-refusal', { convId: this.opts.convId, ...(typeof original === 'string' ? { model: original } : {}) })
        } else {
          // task_started/progress/updated/notification: o ciclo da tarefa (agentTasks.ts).
          const task = this.agentTasks.translate(message)
          if (task) {
            this.emit(task)
            this.stopFence.noteTask(task.taskId, task.status === 'running')
            this.fundoAuto.tarefa(task)
          }
        }
        break

      case 'stream_event':
        // A resposta voltou a chegar: a espera da nova tentativa acabou.
        this.setApiRetry(null)
        if (!message.parent_tool_use_id) {
          this.timing?.mark('firstEvent')
          if ((message.event as { type?: string }).type === 'content_block_delta') this.timing?.mark('firstDelta')
        }
        this.noteTurnFrame(message)
        this.handleStreamEvent(message.event as RawStreamEvent, message.parent_tool_use_id ?? null)
        break

      case 'assistant': {
        this.setApiRetry(null)
        // Antes do limite de uso: o frame do erro de cota também abre o turno.
        this.noteTurnFrame(message)
        if ((this.claudeAuthRoute || this.machineClaudeLogin) && isClaudeAuthFailure(message)) {
          // Vale para a conta da máquina e para conta extra: o processo do CLI guarda o
          // login que leu ao subir, e o failover reinicia a sessão para reler do disco.
          this.authFailedTurn = true
          if (this.machineClaudeLogin) claudeAuthExpiry.markExpired()
        }
        if (!(message as { parent_tool_use_id?: string | null }).parent_tool_use_id && sdkUsageExhausted(message)) {
          this.quotaRejected = true
          break
        }
        // Each assistant message carries the usage of THAT model request. Its
        // input (fresh + cache read + cache write) is the real context-window
        // occupancy at this point — unlike result.usage, which sums the turn.
        // Only count MAIN-thread messages: a subagent (Task/skill) reports its
        // own, separate context (parent_tool_use_id set), which must not be
        // shown as the conversation's context.
        const parentToolUseId = (message as { parent_tool_use_id?: string | null }).parent_tool_use_id ?? null
        const u = (message.message as { usage?: { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } }).usage
        if (u && parentToolUseId === null) {
          this.lastContextTokens =
            (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)
        }
        const blocks = message.message.content as unknown as AssistantBlock[]
        const track = trackOf(message, parentToolUseId)
        // Passo de subagente: o SubagentStop acha a trilha por ele (agentTasks.ts).
        if (parentToolUseId) {
          this.agentTasks.noteSteps(blocks, parentToolUseId)
          this.fundoAuto.passo(parentToolUseId)
        }
        // O modelo que REALMENTE respondeu (no Automático o seletor guarda um
        // sentinela; na troca por cota o modelo muda no meio da tarefa).
        const model = this.responseModel(message)
        this.recordLlmCall(message, blocks, track, model)
        // O texto do agente principal entra no resumo da conversa que o Haiku vê
        // ao escolher memórias. Ferramentas, pensamento e subagentes ficam fora.
        if (parentToolUseId === null && Array.isArray(blocks)) {
          const said = blocks.filter((block) => block.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n')
          this.conversationDigest.add('assistant', said)
        }
        // Conversa de handoff: "ATENÇÃO:"/"DESVIO DO PLANO:" no início de uma linha
        // do agente principal vira aviso em tempo real (toast + celular).
        if (this.opts.handoff && !this.opts.planning && parentToolUseId === null) {
          for (const block of blocks) {
            if (block.type !== 'text' || typeof block.text !== 'string') continue
            for (const line of attentionLines(block.text)) publishHandoffNotice(this.opts.convId, 'atencao', line)
            // A resposta do agente à cobrança do Scrum Master (scrumFeed.ts: só a primeira conta).
            noteScrumAgentText(this.opts.convId, block.text)
          }
        }
        const bubbles = this.handleAssistant(blocks, (message as { aborted?: boolean }).aborted === true, track, model)
        // A recusa do modelo retira respostas pelo uuid: guarda as bolhas que esta virou.
        this.refusalBubbles.remember((message as { uuid?: unknown }).uuid, bubbles)
        break
      }

      case 'user': {
        const parent = (message as { parent_tool_use_id?: string | null }).parent_tool_use_id ?? null
        this.handleUser((message.message.content as unknown) as AssistantBlock[] | string, parent)
        break
      }

      case 'result': {
        const r = message as unknown as {
          subtype: string
          is_error: boolean
          result?: string
          duration_ms: number
          total_cost_usd?: number
          usage?: {
            input_tokens?: number
            output_tokens?: number
            cache_read_input_tokens?: number
            cache_creation_input_tokens?: number
          }
          modelUsage?: Record<string, {
            inputTokens?: number
            outputTokens?: number
            cacheReadInputTokens?: number
            cacheCreationInputTokens?: number
          }>
          origin?: { kind?: string }
          fast_mode_state?: FastModeState
          fast_mode_disabled_reason?: FastModeDisabledReason
        }
        this.timing?.turnEnd((message as { duration_api_ms?: number }).duration_api_ms)
        // Modo rápido pedido mas não servido (conta sem "uso extra", cooldown…):
        // diz o motivo em vez de deixar o toggle parecer ligado. Um aviso por motivo.
        if (fastModeTransport(this.opts.model) === 'anthropic-setting') {
          const notice = fastModeNotice(this.opts.fastMode === true, r.fast_mode_state, r.fast_mode_disabled_reason)
          if (notice && notice.key !== this.lastFastModeNotice) {
            this.lastFastModeNotice = notice.key
            this.emit({ kind: 'status', id: nextId(), text: notice.text })
          } else if (!notice) this.lastFastModeNotice = null
        }
        // A background subagent (Task tool) finishing sends its OWN `result`
        // message into this same stream, tagged `origin.kind === 'peer'`. That
        // is not the end of the main turn — emitting it as `kind: 'result'`
        // would tell the renderer the whole turn is done (clearing the "busy"
        // indicator: spinner, timer, "trabalhando" banner) while the main
        // agent keeps working and producing more tool_use/text afterward.
        // Mirrors the parent_tool_use_id filter already used for the
        // `assistant` case below (context-token tracking).
        if (r.origin?.kind === 'peer') break
        // Rabo do turno abortado por travamento: o terminal dele já saiu (o error
        // incomplete). Emitir outro, ou soltar o lease no meio da retomada, não.
        if (this.isStallAbortTail(message)) {
          this.turns.result(message)
          break
        }
        // De qual envio é este fim — o eco do CLI, não "o último envio".
        const turnIds = this.turns.result(message)
        void this.contextCapture.finish(turnIds)
        // Fim do turno principal (sucesso ou erro): o 1º turno de um handoff acabou.
        this.handoffFirstTurnDone = true
        const usageExhausted = this.quotaRejected || sdkUsageExhausted(message)
        // Turno concluído no login da máquina comprova a sessão válida.
        const authFailed = this.authFailedTurn
        if (this.machineClaudeLogin && !r.is_error && !usageExhausted && !authFailed) claudeAuthExpiry.clear()
        this.authFailedTurn = false
        if (this.currentInputId !== null && this.inputQueueRepository) {
          const inputId = this.currentInputId
          this.currentInputId = null
          // O Stop do usuário fecha o turno com `result` de erro: não é falha a
          // repetir. Voltar para a fila reenviava a mensagem parada e o agente
          // recomeçava a tarefa sozinho (userStopFence.ts).
          const stoppedByUser = this.stopFence.takeCanceledInput(inputId)
          if (stoppedByUser) logSession('stop-input-dropped', { convId: this.opts.convId })
          if ((r.is_error || usageExhausted) && !stoppedByUser) {
            void this.inputQueueRepository.requeueAgentInput(inputId, r.result ?? 'Agent turn failed')
              .then(() => this.drainPersistedInputs())
              .catch((error) => console.warn('[agent-input-queue] requeue failed:', error))
          } else {
            void this.inputQueueRepository.completeAgentInput(inputId)
              .then(() => this.drainPersistedInputs())
              .catch((error) => console.warn('[agent-input-queue] completion failed:', error))
          }
        }
        if (this.watchedSessionId && this.onTurnDurable) {
          const sessionId = this.watchedSessionId
          this.handoffReady = this.onTurnDurable(sessionId, this.mirrorFailed).catch((error) => {
            this.mirrorFailed = true
            // Verificação que caiu com o banco fora do ar (ou o espelho já em
            // reparo) também se recupera sozinha: o reparo refaz a verificação.
            const repair = this.startMirrorRepair(sessionId)
            if (repair === 'started') {
              this.emit({ kind: 'status', id: nextId(), text: mirrorRepairText.started(error instanceof Error ? error.message : String(error)) })
            }
            if (repair !== false) return
            // Sem reparo: a conversa segue pelo transcript local; só a retomada
            // pelo banco fica sem o `resume_ready`.
            this.emit({ kind: 'status', id: nextId(), text: mirrorRepairText.unrepairable(error instanceof Error ? error.message : String(error)) })
          })
        }
        this.restartPersisting = true
        this.markTurnIdle()
        // Belt-and-braces re-read at the end of every turn: if the folder watcher
        // ever misses a write (network drive, antivirus, watcher limits), the card
        // still lands on the truth instead of drifting for the rest of the chat.
        if (this.watchedSessionId) {
          const tasks = readSessionTasks(this.watchedSessionId, this.sessionTasksRoot)
          if (tasks) this.emit({ kind: 'task-list', items: tasks, list: this.taskList() })
        }
        const reconciledUsage = reconcileResultUsage(r.usage, r.modelUsage)
        this.reconcileLiveLlmCalls(r.modelUsage)
        // O tempo do turno entra na conta da conversa (sobrevive a reinícios). Nunca
        // derruba o `result`: até um erro síncrono do repositório vira só aviso.
        if (Number.isFinite(r.duration_ms)) {
          const turnTime = { convId: this.opts.convId, turnId: turnIds?.[0] ?? null, durationMs: r.duration_ms }
          void Promise.resolve()
            .then(() => this.tokenUsageRepository?.insertTurnTime(turnTime))
            .catch((error) => {
              console.warn(`[turn-time] falha ao gravar o tempo do turno conv=${this.opts.convId}: ${error instanceof Error ? error.message : String(error)}`)
            })
        }
        this.emit({
          kind: 'result',
          id: nextId(),
          isError: r.is_error || usageExhausted || authFailed,
          usageExhausted,
          ...(authFailed ? { authFailed: true } : {}),
          text: r.result ?? (r.subtype === 'success' ? 'Done.' : r.subtype),
          durationMs: r.duration_ms,
          // DeepSeek: o CLI calcula com a tabela da Anthropic; vale a estimativa nossa.
          // Kimi: assinatura, sem custo por turno (o CLI usaria a tabela da Anthropic).
          costUsd: isDeepSeekModel(this.opts.model) ? (deepseekCostUsd(reconciledUsage) ?? 0)
            : isKimiModel(this.opts.model) ? 0 : r.total_cost_usd,
          // `|| undefined` so the renderer's `?? fallback` kicks in if we never
          // saw a main-thread assistant usage (0 would otherwise stick).
          contextTokens: this.lastContextTokens || undefined,
          usage: reconciledUsage,
          ...(turnIds ? { turnIds } : {})
        })
        registrarDecisao({
          tipo: 'turno.resultado', convId: this.opts.convId, turnoId: turnIds?.[0] ?? this.ultimoTurnoId ?? undefined,
          dados: {
            ok: !(r.is_error || usageExhausted), subtipo: r.subtype, ms: r.duration_ms, ferramentas: this.ferramentasNoTurno,
            limiteDeUso: usageExhausted, modelo: this.opts.model ?? null, custoUsd: r.total_cost_usd ?? null
          }
        })
        // A lease protects one active turn, not an idle conversation. Release it
        // as soon as the SDK is done so another process cannot be blocked by an
        // abandoned writer; the next send reacquires it in the main process.
        // O envio seguinte não espera a verificação do espelho: se ele já abriu
        // outro turno, o lease é dele — quem solta é o fim desse turno.
        const turnEnd = ++this.turnEnds
        void this.handoffReady.then(async () => {
          if (!this.turnActive) await this.onTurnComplete?.()
          if (turnEnd !== this.turnEnds) return
          this.restartPersisting = false
          appRestart?.changed()
        })
        // Refresh the account-wide usage badge as soon as the turn finishes,
        // even if the SDK did not push a spontaneous rate_limit_event.
        void this.refreshUsage()
        break
      }

      // Account-wide rate-limit status (5h session / weekly / etc.) — only sent
      // for claude.ai subscription sessions. One type per event; the renderer
      // accumulates them into a global map (not tied to this conversation).
      case 'rate_limit_event': {
        const info = (
          message as unknown as {
            rate_limit_info: {
              status: 'allowed' | 'allowed_warning' | 'rejected'
              rateLimitType?:
                | 'five_hour'
                | 'seven_day'
                | 'seven_day_opus'
                | 'seven_day_sonnet'
                | 'seven_day_overage_included'
                | 'overage'
              utilization?: number
              resetsAt?: number
            }
          }
        ).rate_limit_info
        if (info.rateLimitType) {
          this.emit({
            kind: 'rate-limit',
            limits: {
              rateLimitType: info.rateLimitType,
              status: info.status,
              // Só vem com o aviso (allowed_warning); no `allowed` fica ausente
              // e NÃO quer dizer 0% — quem guarda mantém o último número.
              utilization: info.utilization,
              // O CLI manda segundos (header `…-reset`); o contrato é ms.
              resetsAt: toEpochMs(info.resetsAt) ?? undefined,
              updatedAt: Date.now()
            }
          })
        }
        break
      }

      // O próximo pedido provável, depois do `result` (fora do turno). Chegou com
      // outro turno já aberto: é do turno anterior, não vai à tela.
      case 'prompt_suggestion': {
        const text = promptSuggestionFrom(message)
        if (text && !this.turnActive) this.emit({ kind: 'prompt-suggestion', text })
        break
      }

      default:
        break
    }
  }

  /** Frame do turno principal com o eco do CLI: avisa o começo do turno (`turn-start`). */
  private noteTurnFrame(message: unknown): void {
    if ((message as { parent_tool_use_id?: string | null }).parent_tool_use_id) return
    const opened = this.turns.frame(message)
    if (opened) this.emit({ kind: 'turn-start', turnIds: opened })
  }

  private markTurnIdle(): void {
    // Fora do turno nenhum bloco de ferramenta segue aberto: um Stop no meio de
    // um Write nunca manda `content_block_stop`, e o monitor ficaria "escrevendo".
    this.toolInput.finishAll()
    // Idem o bloco de raciocínio: fora do turno não há "pensando desde".
    this.thinking.reset()
    // Fim, erro, interrupção ou travamento: a linha "Compactando…" nunca fica presa.
    this.setCompacting(false)
    // Nem a espera da nova tentativa da API (o `result` passa por aqui também).
    this.setApiRetry(null)
    if (!this.turnActive && this.idleWaiters.size === 0) return
    this.turnActive = false
    // O dispose fecha o turno DEPOIS de tirar a sessão do registro: não recriar.
    if (!this.disposed) presenceUpdate(this, this.opts.convId, this.opts.cwd, { working: false })
    // Nada mais deve rodar: fora do turno, silêncio é o normal.
    this.stopStallWatch()
    this.toolsInFlight.clear()
    for (const resolve of this.idleWaiters) resolve()
    this.idleWaiters.clear()
  }

  /** Hook `SubagentStop` → `agent-task` de fim, se o SDK ainda não fechou a tarefa. */
  private emitSubagentStop(input: unknown): void {
    const ended = this.agentTasks.fromSubagentStop(input)
    if (!ended) return
    this.emit(ended)
    this.stopFence.noteTask(ended.taskId, false)
    this.fundoAuto.tarefa(ended)
  }

  private handleStreamEvent(ev: RawStreamEvent, parentToolUseId: string | null): void {
    // Entrada ao vivo de Edit/Write/MultiEdit/NotebookEdit (toolInputStream.ts).
    // Só do principal: subagente não manda stream_event hoje, e se passar a
    // mandar, o `index` dele colidiria com o do principal no mesmo mapa de blocos.
    if (parentToolUseId === null) {
      this.toolInput.handle(ev)
      this.thinking.handle(ev)
    }
    if (ev.type === 'message_start') {
      this.liveId = ev.message?.id ?? nextId()
      this.liveText = ''
    } else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
      if (!this.liveId) this.liveId = nextId()
      this.liveText += ev.delta.text ?? ''
      this.emit({ kind: 'assistant-text', id: this.liveId, text: this.liveText, final: false })
    }
  }

  /** O id do modelo da resposta; sem ele, o da sessão (init); nunca o sentinela
   *  do Automático ('' quando nada é conhecido). */
  private responseModel(message: unknown): string {
    const raw = (message as { message?: { model?: unknown } }).message?.model
    const fromResponse = typeof raw === 'string' ? raw.trim() : ''
    if (fromResponse && !isAutoModel(fromResponse)) return fromResponse
    if (this.sessionModel) return this.sessionModel
    const chosen = this.opts.model?.trim() ?? ''
    return chosen && !isAutoModel(chosen) ? chosen : ''
  }

  /** Emite os blocos de uma resposta; devolve os ids das bolhas de texto (a recusa do modelo as reescreve). */
  private handleAssistant(blocks: AssistantBlock[], aborted = false, track: TrackInfo = EMPTY_TRACK, model = ''): string[] {
    const textIds: string[] = []
    // Ids dos blocos thinking que já apareceram ao vivo, na ordem: o bloco
    // completo reescreve a mesma bolha. Do subagente não há stream, e a lista
    // é do principal — não consumir.
    const thinkingIds = track.parentToolUseId ? [] : this.thinking.takeIds()
    for (const block of blocks) {
      if (block.type === 'text' && block.text) {
        // Text/thinking from a SUBAGENT must never land in the chat feed — it
        // would interleave with the main agent's answer. The SDK only forwards
        // it when `forwardSubagentText` is on (it isn't), so this is a guard,
        // not a live path.
        if (track.parentToolUseId) continue
        const id = this.liveId ?? nextId()
        textIds.push(id)
        this.emit({
          kind: 'assistant-text',
          id,
          text: block.text,
          final: true,
          ...(aborted ? { aborted: true as const } : {})
        })
      } else if (block.type === 'thinking' && block.thinking) {
        if (track.parentToolUseId) continue
        this.emit({ kind: 'thinking', id: thinkingIds.shift() ?? nextId(), text: block.thinking })
      } else if (block.type === 'tool_use') {
        // O plano declarado abre a trava do quadro. Marcado aqui, e não no gate,
        // porque a ferramenta de plano é auto-aprovada e pode nem chegar lá.
        if (!track.parentToolUseId) notePlanTool(this.planGate, block.name ?? '')
        if (!track.parentToolUseId) {
          this.skillado.notarFerramenta(block.name ?? '', block.input)
          this.ferramentasNoTurno++
          this.notarLeituraDeMemoria(block.name ?? '', block.input)
        }
        this.emit({
          kind: 'tool-use',
          id: block.id ?? nextId(),
          name: block.name ?? 'tool',
          input: block.input,
          // Which track ran this call: null = main agent, otherwise the `Task`
          // call that spawned the subagent. The renderer routes on this.
          parentToolUseId: track.parentToolUseId,
          ...(track.subagentType ? { subagentType: track.subagentType } : {}),
          ...(track.taskDescription ? { taskDescription: track.taskDescription } : {}),
          ...(model ? { model } : {})
        })
      }
    }
    // Some aborted frames carry no completed text block even though partial
    // deltas already painted text. Re-emit that live row only to attach the flag.
    if (aborted && textIds.length === 0 && this.liveId && this.liveText) {
      textIds.push(this.liveId)
      this.emit({ kind: 'assistant-text', id: this.liveId, text: this.liveText, final: true, aborted: true })
    }
    this.liveId = null
    this.liveText = ''
    return textIds
  }

  private handleUser(content: AssistantBlock[] | string, parentToolUseId: string | null = null): void {
    // Whatever came in feeds `inputPreview` of the NEXT llm-call on this same
    // node — the user's own message for the root, or a tool result for a
    // node whose last turn was a tool call.
    const nodeId = parentToolUseId ?? this.getTurnId()
    if (typeof content === 'string') {
      if (content) this.llmNodeInputPreview.set(nodeId, content.slice(0, 4000))
      return
    }
    const previewParts: string[] = []
    for (const block of content) {
      if (block.type === 'tool_result') {
        const raw = (block as unknown as { content?: unknown; tool_use_id?: string; is_error?: boolean })
        const text = stringifyToolResult(raw.content)
        previewParts.push(text)
        this.emit({
          kind: 'tool-result',
          id: nextId(),
          toolUseId: raw.tool_use_id ?? '',
          isError: Boolean(raw.is_error) && !this.answeredQuestionIds.delete(raw.tool_use_id ?? ''),
          text,
          parentToolUseId
        })
      } else if (block.type === 'text' && block.text) {
        previewParts.push(block.text)
      }
    }
    if (previewParts.length > 0) this.llmNodeInputPreview.set(nodeId, previewParts.join('\n').slice(0, 4000))
  }

  /**
   * One row for the "Tokens" panel's usage tree — a real call to the model,
   * attributed to the node (turn root or subagent) that made it. See
   * docs/superpowers/specs/2026-09-19-arvore-consumo-tokens-design.md.
   */
  private reconcileLiveLlmCalls(modelUsage: Record<string, {
    inputTokens?: number
    outputTokens?: number
    cacheReadInputTokens?: number
    cacheCreationInputTokens?: number
  }> | undefined): void {
    if (!modelUsage) return
    // modelUsage é o total ACUMULADO do modelo no turno: cada chamada fica com o
    // uso da própria resposta. Só uma chamada zerada (única do modelo) recebe o
    // que falta do total. ponytail: 2+ zeradas do mesmo modelo ficam em zero.
    const calls = [...this.turnLlmCalls]
    const isZero = (t: TokenUsage): boolean => !t.input && !t.output && !t.cacheRead && !t.cacheWrite
    for (const [key, call] of calls) {
      const totals = modelUsage[call.model]
      if (!totals || !isZero(call.tokens)) continue
      const same = calls.filter(([, c]) => c.model === call.model)
      if (same.filter(([, c]) => isZero(c.tokens)).length !== 1) continue
      const rest = (total: number | undefined, pick: (t: TokenUsage) => number): number =>
        Math.max(0, (total ?? 0) - same.reduce((sum, [, c]) => sum + pick(c.tokens), 0))
      const tokens: TokenUsage = {
        input: rest(totals.inputTokens, (t) => t.input),
        output: rest(totals.outputTokens, (t) => t.output),
        cacheRead: rest(totals.cacheReadInputTokens, (t) => t.cacheRead),
        cacheWrite: rest(totals.cacheCreationInputTokens, (t) => t.cacheWrite)
      }
      this.turnLlmCalls.set(key, { ...call, tokens })
      if (call.persistentId) {
        void this.tokenUsageRepository
          ?.updateLlmCall(call.persistentId, {
            inputTokens: tokens.input,
            outputTokens: tokens.output,
            cacheReadTokens: tokens.cacheRead,
            cacheWriteTokens: tokens.cacheWrite
          })
          .catch((error) => {
            console.warn(`[token-usage] falha ao corrigir llm_call id=${call.persistentId}: ${error instanceof Error ? error.message : String(error)}`)
          })
      }
      this.emit({
        kind: 'llm-call',
        node_id: call.nodeId,
        parent_node_id: this.llmNodeParents.get(call.nodeId) ?? null,
        seq: call.seq,
        model: call.model,
        tokens,
        inputPreview: '',
        outputPreview: '',
        createdAt: Date.now()
      })
    }
  }

  private recordLlmCall(message: unknown, blocks: AssistantBlock[], track: TrackInfo, model: string): void {
    const m = message as {
      message?: {
        usage?: {
          input_tokens?: number
          output_tokens?: number
          cache_read_input_tokens?: number
          cache_creation_input_tokens?: number
        }
      }
    }
    const usage = m.message?.usage
    const nodeId = track.parentToolUseId ?? this.getTurnId()
    const parentNodeId = this.llmNodeParents.get(nodeId) ?? null

    // A `Task`/`Agent` tool-use spawns a new node whose parent is THIS node —
    // registered before the seq/preview bookkeping below so a subagent's
    // future calls can already resolve their parent.
    for (const block of blocks) {
      if (block.type === 'tool_use' && block.id && SPAWN_TOOLS.has(block.name ?? '')) {
        this.llmNodeParents.set(block.id, nodeId)
        this.contextCapture.subagent(block.id, block.input)
      }
    }

    // O SDK manda um `assistant` por bloco, todos com o mesmo message.id e o
    // mesmo usage: é UMA resposta, contada uma vez (os spawns acima veem todo
    // bloco). ponytail: fica o usage do 1º bloco; somar o maior se divergirem.
    const messageId = (m.message as { id?: string } | undefined)?.id
    if (messageId) {
      if (this.turnLlmMessageIds.has(messageId)) return
      this.turnLlmMessageIds.add(messageId)
    }
    // Modelos do turno no histórico do contexto (uma chamada por resposta).
    this.contextCapture.llmCall(model, track.parentToolUseId)

    const seq = (this.llmNodeSeq.get(nodeId) ?? 0) + 1
    this.llmNodeSeq.set(nodeId, seq)

    const tokens: TokenUsage = {
      input: usage?.input_tokens ?? 0,
      output: usage?.output_tokens ?? 0,
      cacheRead: usage?.cache_read_input_tokens ?? 0,
      cacheWrite: usage?.cache_creation_input_tokens ?? 0
    }
    const outputPreview = buildOutputPreview(blocks)
    const inputPreview = this.llmNodeInputPreview.get(nodeId) ?? ''
    const createdAt = Date.now()

    this.turnLlmCalls.set(`${nodeId}\u0000${seq}`, { nodeId, seq, model, tokens })
    this.emit({
      kind: 'llm-call',
      node_id: nodeId,
      parent_node_id: parentNodeId,
      seq,
      model,
      tokens,
      inputPreview,
      outputPreview,
      ...(track.subagentType ? { subagentType: track.subagentType } : {}),
      ...(track.taskDescription ? { taskDescription: track.taskDescription } : {}),
      createdAt
    })

    void this.tokenUsageRepository
      ?.insertLlmCall({
        convId: this.opts.convId,
        turnId: this.getTurnId(),
        nodeId,
        parentNodeId,
        subagentType: track.subagentType ?? null,
        taskDescription: track.taskDescription ?? null,
        seq,
        model,
        inputTokens: tokens.input,
        outputTokens: tokens.output,
        cacheReadTokens: tokens.cacheRead,
        cacheWriteTokens: tokens.cacheWrite,
        inputPreview,
        outputPreview
      })
      .then((stored) => {
        const key = `${nodeId}\u0000${seq}`
        const current = this.turnLlmCalls.get(key)
        if (current) {
          this.turnLlmCalls.set(key, { ...current, persistentId: stored.id })
          {
            void this.tokenUsageRepository
              ?.updateLlmCall(stored.id, {
                inputTokens: current.tokens.input,
                outputTokens: current.tokens.output,
                cacheReadTokens: current.tokens.cacheRead,
                cacheWriteTokens: current.tokens.cacheWrite
              })
              .catch((error) => console.warn(`[token-usage] falha ao corrigir llm_call id=${stored.id}: ${error instanceof Error ? error.message : String(error)}`))
          }
        }
      })
      .catch((error) => {
        console.warn(
          `[token-usage] falha ao gravar llm_calls conv=${this.opts.convId} node=${nodeId}: ${
            error instanceof Error ? error.message : String(error)
          }`
        )
      })
  }
}

function reconcileResultUsage(
  usage:
    | {
        input_tokens?: number
        output_tokens?: number
        cache_read_input_tokens?: number
        cache_creation_input_tokens?: number
      }
    | undefined,
  modelUsage:
    | Record<string, {
        inputTokens?: number
        outputTokens?: number
        cacheReadInputTokens?: number
        cacheCreationInputTokens?: number
      }>
    | undefined
): { input: number; output: number; cacheRead: number; cacheWrite: number } | undefined {
  if (!usage && !modelUsage) return undefined

  const reconciled = {
    input: usage?.input_tokens ?? 0,
    output: usage?.output_tokens ?? 0,
    cacheRead: usage?.cache_read_input_tokens ?? 0,
    cacheWrite: usage?.cache_creation_input_tokens ?? 0
  }

  // Claude Code's final result can report zeros while modelUsage contains the
  // authoritative per-model totals. Sum all models because a turn may include
  // both the main model and subagents; never discard already-populated fields.
  if (modelUsage) {
    const final = Object.values(modelUsage).reduce(
      (totals, model) => ({
        input: totals.input + (model.inputTokens ?? 0),
        output: totals.output + (model.outputTokens ?? 0),
        cacheRead: totals.cacheRead + (model.cacheReadInputTokens ?? 0),
        cacheWrite: totals.cacheWrite + (model.cacheCreationInputTokens ?? 0)
      }),
      { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
    )
    if (reconciled.input === 0) reconciled.input = final.input
    if (reconciled.output === 0) reconciled.output = final.output
    if (reconciled.cacheRead === 0) reconciled.cacheRead = final.cacheRead
    if (reconciled.cacheWrite === 0) reconciled.cacheWrite = final.cacheWrite
  }

  return reconciled
}

function stringifyToolResult(content: unknown): string {
  if (typeof content === 'string') return content.slice(0, 4000)
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        const b = c as { type?: string; text?: string }
        if (b.type === 'text') return b.text ?? ''
        if (b.type === 'image') return '[image]'
        return ''
      })
      .join('\n')
      .slice(0, 4000)
  }
  return ''
}
