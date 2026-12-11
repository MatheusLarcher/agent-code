import { query, type Options, type PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { readFile, readdir, stat } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { getCacheInfo } from './store'
import { claudeObserverEnv } from './observerQuery'
import { readPersistedKv, writePersistedKv } from './persistence/kvFacade'
import { realPathInside } from './memory/memoryPaths'
import { createMemoryMcpServer } from './memory/memoryTools'
import { memoryService, secretSink, secretVaultEnabled } from './memory/memoryRuntime'
import { userRequestFromPrompt } from './memory/conversationSeed'
import { accountsRoot, machineConfigDir } from './accounts/accountDirs'

export const CURATOR_MARKER = 'AGENT_CODE_MEMORY_CURATOR_V1'
export const CURATOR_STATE_KEY = 'memory-curator:last-run-at'
/** Quantas linhas de cada transcrição já foram analisadas: {caminho: linhas}. */
export const CURATOR_CURSORS_KEY = 'memory-curator:cursors'
export const CURATOR_INTERVAL_MS = 24 * 60 * 60_000
/** Modelo fixo: a curadoria é leitura de diálogo, não precisa do modelo da conversa. */
export const CURATOR_MODEL = 'claude-haiku-5-5'
/** Teto de texto por sessão do curador; trechos de várias conversas dividem o lote. */
const BATCH_CHARS = 60_000
const USER_CHARS = 8_000
const ASSISTANT_CHARS = 1_500
/** Carimbo que o app põe em toda mensagem do usuário (buildContextStamp, agentSession.ts).
 *  Só conversa com ele é do Agent Code — VS Code, Claude Desktop e terminal não têm. */
const STAMP = '[Contexto do sistema: mensagem enviada'

export const MEMORY_CURATOR_INSTRUCTIONS = `${CURATOR_MARKER}
Você é o curador diário de memórias do agent-code. Trabalha fora da conversa normal do usuário.

Analise SOMENTE correções ou ensinamentos explícitos feitos pelo usuário ao LLM que o LLM não
teria acertado sozinho: API/documentação que mudou, comportamento real que contradisse o modelo,
convenção não derivável do código/git ou tentativa que falhou e cujo caminho correto o usuário
ensinou. Ignore debug resolvido pelo próprio LLM, decisões triviais, preferências óbvias e fatos
já deriváveis do repositório.

O trecho pode juntar várias conversas; cada uma abre com "Fonte:". O que vem antes de
"--- novo ---" já foi analisado numa passada anterior: é só contexto, não proponha nada dele.

Você NÃO escreve arquivos. Para salvar, use a ferramenta memory_propose; ela grava o arquivo e
regenera o índice. Use memory_list para achar o tópico existente e a revisão dele.

Para cada correção realmente relevante:
1. Procure a memória do mesmo tópico (memory_list / Read). Existindo, use op "update" com o
   expected_revision devolvido, complementando o texto. Nunca apague conteúdo nem marque como
   obsoleto; op "retire" só quando o fato virou falso.
2. Memória nova: op "create", um fato por <slug-kebab>.md, com este corpo:
---
name: slug-kebab
description: gancho curto e específico
metadata:
  type: feedback
---
# Título claro
Rule: regra aprendida.
Why: erro/tentativa que motivou a correção.
How to apply: quando e como usar a regra.
Fix applied: correção concreta que o LLM fez depois do feedback.
3. O índice MEMORY.md é gerado pelo app a partir do title e do hook que você passar — não tente
   editá-lo. Escreva o hook curto e específico, perto de 150 caracteres.
4. A pasta pode ter subpastas de agrupamento (ex.: "2D/"). O nome da subpasta é contexto: memória
   sobre aquele assunto usa rel_path "2D/arquivo.md". Ao procurar o tópico existente, olhe também
   dentro das subpastas.
5. Se o trecho contiver uma credencial (chave, token, senha), passe-a em secrets: [{name, value}];
   o valor vai para o cofre cifrado e o texto guarda só o marcador.

Se não houver correção qualificada, não proponha nada. Use apenas Read/Glob/Grep para inspecionar.`

type AgentRunner = (args: {
  memoriesDir: string
  transcript: string
  /** Transcrições que têm trecho neste lote. */
  sources: string[]
  batch: number
  batches: number
}) => Promise<void>

export interface CuratorRunOptions {
  now?: number
  /** Timestamp (ms) of the last successful run. Transcripts are scanned since
   *  this point, not just the last 24h, so a gap in app usage (closed for
   *  several days) is caught up in full instead of silently skipped. Omit
   *  on the very first run ever (no prior state to catch up from). */
  lastRunAt?: number
  /** Pastas `projects` do CLI a varrer. Padrão: a da máquina e a de cada conta. */
  projectsDirs?: string[]
  memoriesDir?: string
  runAgent?: AgentRunner
  readCursors?: () => Promise<string | null>
  writeCursors?: (value: string) => Promise<void>
}

export interface CuratorRunResult {
  /** Conversas com trecho novo enviado ao curador. */
  transcripts: number
  /** Sessões (lotes) do curador que terminaram OK. */
  chunks: number
}

export function memoryCuratorDelay(lastRunAt: number, now: number): number {
  return Number.isFinite(lastRunAt) ? Math.max(0, lastRunAt + CURATOR_INTERVAL_MS - now) : 0
}

/** Auto-approval gate with no renderer prompt and no write access outside memories. */
export function memoryCuratorPermission(
  memoriesDir: string,
  toolName: string,
  input: Record<string, unknown>
): Promise<PermissionResult> {
  const allow = (): Promise<PermissionResult> =>
    Promise.resolve({ behavior: 'allow', updatedInput: input })
  const deny = (message: string): Promise<PermissionResult> =>
    Promise.resolve({ behavior: 'deny', message })

  if (toolName === 'Glob') {
    const base = typeof input.path === 'string' ? input.path : memoriesDir
    const pattern = typeof input.pattern === 'string' ? input.pattern : ''
    return realPathInside(memoriesDir, resolve(memoriesDir, base)) && !isAbsolute(pattern) && !pattern.includes('..')
      ? allow()
      : deny('O curador só pode listar a pasta de memórias.')
  }
  if (toolName === 'Grep') {
    const base = typeof input.path === 'string' ? input.path : memoriesDir
    return realPathInside(memoriesDir, resolve(memoriesDir, base))
      ? allow()
      : deny('O curador só pode pesquisar a pasta de memórias.')
  }

  // Saving goes through the memory service, exactly like a chat session: the
  // curator no longer writes the .md or the index itself.
  if (toolName.startsWith('mcp__memory__')) return allow()
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(toolName)) {
    return deny('O curador não escreve arquivos; use memory_propose (create/update/retire).')
  }

  const rawPath = input.file_path
  if (toolName !== 'Read' || typeof rawPath !== 'string') {
    return deny('Ferramenta indisponível no job de memórias.')
  }
  if (!realPathInside(memoriesDir, resolve(memoriesDir, rawPath))) {
    return deny('O curador só pode acessar arquivos dentro da pasta de memórias.')
  }
  return allow()
}

/** Tira o que o app injeta em volta do pedido: lembretes do CLI, o carimbo de
 *  contexto, blocos `[X]...[/X]` (OUTRAS_CONVERSAS, PROJECTS_ON_THIS_MACHINE,
 *  PERSISTENT_MEMORY_UPDATE, SKILL_CATALOG_UPDATE, SKILLADO) e memória anexada. */
export function stripInjectedText(text: string): string {
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '')
    .replace(/<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi, '')
    .replace(/\[Contexto do sistema: mensagem enviada[^\n]*?\]/g, '')
    // `[SKILLADO: "nome" carregada — ...]` leva texto depois do nome; o fechamento é só `[/SKILLADO]`.
    .replace(/\[([A-Z][A-Z0-9_]*)(?::[^\n\]]*)?\][\s\S]*?\[\/\1\]/g, '')
    // A indicação do SKILLADO não tem fechamento quando nenhuma skill veio carregada.
    .replace(/^\[SKILLADO\] .*$/gm, '')
    .replace(/^Use a ferramenta Skill para ler as indicadas.*$/gm, '')
    .replace(/--- Memória relevante: ([^\n]+?) ---\n[\s\S]*?\n\[…\] \(memória completa em \1\)/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Uma fala da conversa, já limpa: só texto, nunca ferramenta. */
interface Entry {
  role: 'USER' | 'ASSISTANT'
  text: string
  /** Índice da linha do JSONL (é o que o cursor conta). */
  line: number
  /** Timestamp do registro em ms (NaN se faltar). */
  at: number
}

function textParts(content: unknown): string[] {
  if (typeof content === 'string') return [content]
  if (!Array.isArray(content)) return []
  const parts: string[] = []
  for (const block of content) {
    const item = block as Record<string, unknown> | null
    if (item && item.type === 'text' && typeof item.text === 'string') parts.push(item.text)
  }
  return parts
}

function transcriptEntry(raw: string, line: number): Entry | null {
  let record: Record<string, unknown>
  try {
    record = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
  if (record.type !== 'user' && record.type !== 'assistant') return null
  if (record.isSidechain === true) return null
  const message = record.message as Record<string, unknown> | undefined
  const at = typeof record.timestamp === 'string' ? Date.parse(record.timestamp) : NaN
  // tool_use e tool_result nunca entram: eram 86% do que o curador lia.
  const parts = textParts(message?.content)
  if (message?.role === 'user') {
    // Só o pedido carimbado pelo app é fala do usuário; resultado de ferramenta,
    // comando do CLI e retomada de sessão não têm o carimbo.
    const prompt = parts.find((part) => part.startsWith(STAMP))
    if (!prompt) return null
    const text = stripInjectedText(userRequestFromPrompt(prompt) ?? prompt).slice(0, USER_CHARS)
    return text ? { role: 'USER', text, line, at } : null
  }
  if (message?.role === 'assistant') {
    const text = stripInjectedText(parts.join('\n')).slice(0, ASSISTANT_CHARS)
    return text ? { role: 'ASSISTANT', text, line, at } : null
  }
  return null
}

/** Linhas completas do JSONL. A última só conta se já for um JSON inteiro:
 *  o CLI pode estar no meio da escrita dela. */
function completeLines(raw: string): string[] {
  const lines = raw.split('\n')
  const last = lines.pop() ?? ''
  if (last.trim()) {
    try {
      JSON.parse(last)
      lines.push(last)
    } catch {
      /* linha ainda sendo escrita: fica para a próxima passada */
    }
  }
  return lines
}

const renderEntries = (entries: Entry[]): string => entries.map((e) => `${e.role}: ${e.text}`).join('\n\n')

/** Pedaço de um lote: o trecho novo de uma conversa (ou parte dele). */
interface Piece {
  path: string
  text: string
  /** Linhas lidas a gravar no cursor quando o lote terminar bem; só na última parte. */
  cursor?: number
}

/**
 * Trecho novo de uma conversa: as falas depois do cursor, precedidas da última
 * troca anterior como contexto. Sem fala nova do usuário, não há trecho — o
 * cursor fica onde está e a resposta solta volta junto com o próximo pedido.
 */
function conversationPieces(path: string, raw: string, cursor: number | undefined, since: number): Piece[] {
  const lines = completeLines(raw)
  const entries: Entry[] = []
  lines.forEach((line, index) => {
    const entry = transcriptEntry(line, index)
    if (entry) entries.push(entry)
  })
  // Conversa do VS Code, Claude Desktop ou terminal: nenhum pedido carimbado.
  if (!entries.some((e) => e.role === 'USER')) return []

  let start = cursor
  if (start === undefined || start > lines.length) {
    // Primeira vez (ou arquivo reescrito): começa no que é da janela, sem reler o histórico.
    start = entries.find((e) => !(e.at < since))?.line ?? lines.length
  }
  const fresh = entries.filter((e) => e.line >= start)
  if (!fresh.some((e) => e.role === 'USER')) return []
  const before = entries.filter((e) => e.line < start)
  const lastUser = before.map((e) => e.role).lastIndexOf('USER')
  const context = lastUser >= 0 ? renderEntries(before.slice(lastUser)) + '\n\n--- novo ---\n\n' : ''

  // Conversa maior que um lote vira partes; só a última avança o cursor.
  const pieces: Piece[] = []
  let head = `Fonte: ${path}\n\n${context}`
  let current: Entry[] = []
  for (const entry of fresh) {
    if (current.length && head.length + renderEntries([...current, entry]).length > BATCH_CHARS) {
      pieces.push({ path, text: head + renderEntries(current) })
      head = `Fonte: ${path} (continuação)\n\n`
      current = []
    }
    current.push(entry)
  }
  pieces.push({ path, text: head + renderEntries(current), cursor: lines.length })
  return pieces
}

async function walkJsonl(root: string): Promise<string[]> {
  const found: string[] = []
  const pending = [root]
  while (pending.length) {
    const dir = pending.shift()!
    let entries: import('node:fs').Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) pending.push(path)
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(path)
    }
  }
  return found
}

/** Pastas `projects` do CLI que o Agent Code usa: a da máquina e a de cada conta. */
async function defaultProjectsDirs(): Promise<string[]> {
  const dirs = [join(machineConfigDir(), 'projects')]
  const root = accountsRoot(getCacheInfo().localDir)
  try {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isDirectory()) dirs.push(join(root, entry.name, 'projects'))
    }
  } catch {
    /* sem contas separadas */
  }
  return [...new Set(dirs)]
}

/** Todas as transcrições (para podar cursores) e as mexidas desde `since`, da mais antiga à mais nova. */
async function scanTranscripts(dirs: string[], since: number): Promise<{ all: Set<string>; recent: string[] }> {
  const all = new Set<string>()
  for (const dir of dirs) for (const path of await walkJsonl(dir)) all.add(path)
  const recent: Array<{ path: string; mtime: number }> = []
  for (const path of all) {
    try {
      const info = await stat(path)
      if (info.mtimeMs >= since) recent.push({ path, mtime: info.mtimeMs })
    } catch {
      /* vanished during scan */
    }
  }
  recent.sort((a, b) => a.mtime - b.mtime)
  return { all, recent: recent.map((item) => item.path) }
}

function parseCursors(raw: string | null): Record<string, number> {
  try {
    const parsed = JSON.parse(raw ?? '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const cursors: Record<string, number> = {}
    for (const [path, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isInteger(value) && value >= 0) cursors[path] = value
    }
    return cursors
  } catch {
    return {}
  }
}

export async function runMemoryCuratorAgent(args: Parameters<AgentRunner>[0]): Promise<void> {
  const service = memoryService()
  if (!service) {
    // Storage offline or not bound yet. Skipping is the honest outcome: the old
    // direct-write path would put the files out of sync with the database.
    throw new Error('Serviço de memória indisponível; curadoria adiada.')
  }
  // Sem conversa de origem: a conta que a regra de conversa nova escolheria.
  const env = await claudeObserverEnv(undefined, '')
  const options: Options = {
    cwd: args.memoriesDir,
    model: CURATOR_MODEL,
    executable: 'node',
    maxTurns: 12,
    ...(env ? { env } : {}),
    permissionMode: 'default',
    settingSources: [],
    // A única pasta de memória é a da pasta de dados (Configurações); a
    // auto-memória do CLI poria ~/.claude/projects/<cwd>/memory no prompt.
    settings: { autoMemoryEnabled: false },
    additionalDirectories: [args.memoriesDir],
    tools: ['Read', 'Glob', 'Grep', 'mcp__memory__memory_propose', 'mcp__memory__memory_list'],
    mcpServers: {
      memory: createMemoryMcpServer({
        service,
        vault: secretSink(),
        secretVaultEnabled,
        // The curator reads transcripts in bulk; it may STORE a secret it finds,
        // but it has no reason to read one back out of the vault.
        readSecret: null,
        conversationId: 'curator',
        agent: 'curator'
      })
    },
    systemPrompt: {
      type: 'preset',
      preset: 'claude_code',
      append: `${MEMORY_CURATOR_INSTRUCTIONS}\n\nA pasta de memórias autorizada nesta execução é EXATAMENTE:\n${args.memoriesDir}\nNão use o diretório automático ~/.claude/projects/.../memory do Claude Code.`
    },
    canUseTool: (toolName, input) => memoryCuratorPermission(args.memoriesDir, toolName, input)
  }
  const prompt =
    `${CURATOR_MARKER}\nPasta de memórias: ${args.memoriesDir}\n` +
    `Lote ${args.batch}/${args.batches}: ${args.sources.length} conversa(s); cada trecho abre com "Fonte:". ` +
    `O que vem antes de "--- novo ---" já foi analisado e é só contexto.\n\n${args.transcript}`
  let failure = ''
  for await (const message of query({ prompt, options })) {
    if (message.type === 'result' && message.is_error) failure = message.subtype
  }
  if (failure) throw new Error(failure)
}


export async function runMemoryCuratorOnce(options: CuratorRunOptions = {}): Promise<CuratorRunResult> {
  const now = options.now ?? Date.now()
  const projectsDirs = options.projectsDirs ?? (await defaultProjectsDirs())
  const memoriesDir = options.memoriesDir ?? getCacheInfo().memoriesDir
  const runAgent = options.runAgent ?? runMemoryCuratorAgent
  const readCursors = options.readCursors ?? (() => readPersistedKv(CURATOR_CURSORS_KEY))
  const writeCursors = options.writeCursors ?? ((value: string) => writePersistedKv(CURATOR_CURSORS_KEY, value))
  // Catch up from the last successful run, not a fixed 24h lookback: the app
  // isn't always open daily, and a fixed window would silently drop any day
  // the scheduler missed (its transcripts age out of "last 24h" and never
  // come back into a future window).
  const since =
    options.lastRunAt !== undefined && Number.isFinite(options.lastRunAt)
      ? options.lastRunAt
      : now - CURATOR_INTERVAL_MS
  const { all, recent } = await scanTranscripts(projectsDirs, since)
  const cursors = parseCursors(await readCursors())
  // Transcrição apagada não volta: o cursor dela só ocuparia espaço.
  for (const path of Object.keys(cursors)) if (!all.has(path)) delete cursors[path]

  const pieces: Piece[] = []
  for (const path of recent) {
    let raw: string
    try {
      raw = await readFile(path, 'utf8')
    } catch {
      continue
    }
    // Never curate the curators: their prompt embeds old transcripts and would
    // recursively manufacture duplicate feedback on the next daily pass.
    if (raw.includes(CURATOR_MARKER)) continue
    pieces.push(...conversationPieces(path, raw, cursors[path], since))
  }

  // Várias conversas por sessão do curador, até ~BATCH_CHARS cada.
  const batches: Piece[][] = []
  let size = 0
  for (const piece of pieces) {
    const last = batches[batches.length - 1]
    if (!last || size + piece.text.length > BATCH_CHARS) {
      batches.push([piece])
      size = piece.text.length
    } else {
      last.push(piece)
      size += piece.text.length + 2
    }
  }

  const sent = new Set<string>()
  let chunkCount = 0
  try {
    for (let index = 0; index < batches.length; index++) {
      const batch = batches[index]
      const sources = [...new Set(batch.map((piece) => piece.path))]
      // Erro (limite da assinatura, rate limit, is_error) sobe e para a passada
      // inteira; os cursores dos lotes anteriores já estão gravados.
      await runAgent({
        memoriesDir,
        transcript: batch.map((piece) => piece.text).join('\n\n'),
        sources,
        batch: index + 1,
        batches: batches.length
      })
      chunkCount++
      for (const path of sources) sent.add(path)
      for (const piece of batch) if (piece.cursor !== undefined) cursors[piece.path] = piece.cursor
      await writeCursors(JSON.stringify(cursors))
    }
  } finally {
    // MEMORY.md is now generated from the database, so the old add-only patcher
    // would fight it. Reconciling re-projects whatever a crash left behind.
    if (chunkCount > 0) await memoryService()?.reconcile()
  }
  return { transcripts: sent.size, chunks: chunkCount }
}

export interface CuratorSchedulerOptions {
  now?: () => number
  runOnce?: (options: CuratorRunOptions) => Promise<CuratorRunResult>
  readCheckpoint?: () => Promise<string | null>
  writeCheckpoint?: (value: string) => Promise<void>
}

/** Daily in-process scheduler. It catches up after app startup without creating
 *  an OS task and never emits anything into a user's chat. */
export async function startMemoryCuratorScheduler(options: CuratorSchedulerOptions = {}): Promise<() => void> {
  const now = options.now ?? Date.now
  const runOnce = options.runOnce ?? runMemoryCuratorOnce
  const readCheckpoint = options.readCheckpoint ?? (() => readPersistedKv(CURATOR_STATE_KEY))
  const writeCheckpoint = options.writeCheckpoint ?? ((value: string) => writePersistedKv(CURATOR_STATE_KEY, value))
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null

  let saved = 0
  let checkpointLoaded = false
  const loadCheckpoint = async (): Promise<number> => {
    const raw = await readCheckpoint()
    const value = raw === null ? 0 : Number(raw)
    if (!Number.isFinite(value) || value < 0 || (raw !== null && !raw.trim())) {
      throw new Error('Invalid memory curator checkpoint')
    }
    return value
  }
  try {
    saved = await loadCheckpoint()
    checkpointLoaded = true
  } catch (error) {
    console.warn('[memory-curator] checkpoint unavailable; scan deferred:', error)
  }
  // Carried across runs so a scan can catch up since the last successful
  // completion instead of only the last 24h (see runMemoryCuratorOnce).
  let lastRunAt: number | undefined = Number.isFinite(saved) && saved > 0 ? saved : undefined

  const schedule = (delay: number): void => {
    if (stopped) return
    timer = setTimeout(() => void run(), delay)
  }
  const run = async (): Promise<void> => {
    if (stopped) return
    try {
      if (!checkpointLoaded) {
        saved = await loadCheckpoint()
        lastRunAt = saved > 0 ? saved : undefined
        checkpointLoaded = true
        if (memoryCuratorDelay(saved, now()) > 0) return
      }
      if (stopped) return
      const since = lastRunAt
      const runStartedAt = now()
      await runOnce({ lastRunAt: since, now: runStartedAt })
      // Persist before advancing the in-memory cursor. Either failure leaves
      // the previous window intact; changes during the scan belong to the next run.
      await writeCheckpoint(String(runStartedAt))
      lastRunAt = runStartedAt
    } catch (error) {
      console.warn('[memory-curator] daily job or checkpoint failed:', error)
    } finally {
      schedule(CURATOR_INTERVAL_MS)
    }
  }

  const dueIn = memoryCuratorDelay(saved, now())
  schedule(dueIn)
  return () => {
    stopped = true
    if (timer) clearTimeout(timer)
  }
}
