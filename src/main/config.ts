import { safeStorage } from 'electron'
import { boardFlowConfig, DEFAULT_BOARD_FLOW, scrumMasterConfig, type AppConfig } from '../shared/ipc'

/** Inteiro de 1 a 60 (dias ou cartões); qualquer outra coisa vira o padrão. */
const diasValidos = (v: unknown, padrao: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 60 ? v : padrao)
import { kvGet } from './store'
import {
  defaultAppConfig,
  mergeAppConfig,
  normalizeAllowedAutoModels,
  normalizeAutoModeClassifierModel,
  normalizeMemorySelector,
  normalizeSkillCategorias,
  normalizeSkillOverrides,
  parseStoredAppConfig
} from './persistence/configData'
import { hasConfiguredKvRepository, readPersistedKvMany, writePersistedKv } from './persistence/kvFacade'
import { migratePlanningEffort } from '../shared/autoEffort'
import { StorageError } from './persistence/types'

type Field = {
  key: string
  sensitive?: boolean
  get(config: AppConfig): unknown
  patch(value: unknown): Partial<AppConfig>
}

const FIELDS: Field[] = [
  { key: 'config.voice.voice', get: (c) => c.voice.voice, patch: (v) => ({ voice: { voice: v } as AppConfig['voice'] }) },
  { key: 'config.voice.engine', get: (c) => c.voice.engine, patch: (v) => ({ voice: { engine: v } as AppConfig['voice'] }) },
  { key: 'config.voice.openaiVoice', get: (c) => c.voice.openaiVoice, patch: (v) => ({ voice: { openaiVoice: v } as AppConfig['voice'] }) },
  { key: 'config.voice.openaiKey', sensitive: true, get: (c) => c.voice.openaiKey, patch: (v) => ({ voice: { openaiKey: v as string } as AppConfig['voice'] }) },
  { key: 'config.voice.speed', get: (c) => c.voice.speed, patch: (v) => ({ voice: { speed: v as number } as AppConfig['voice'] }) },
  // Ausente (config de antes do seletor) = sem escolha explícita: o boot grava o padrão (turbo-q8).
  { key: 'config.voice.whisperModel', get: (c) => c.voice.whisperModel, patch: (v) => ({ voice: { whisperModel: v } as AppConfig['voice'] }) },
  { key: 'config.transcribeEngine', get: (c) => c.transcribeEngine, patch: (v) => ({ transcribeEngine: v as AppConfig['transcribeEngine'] }) },
  { key: 'config.localSpeech.model', get: (c) => c.localSpeech.model, patch: (v) => ({ localSpeech: { model: v as string } }) },
  { key: 'config.ollama.enabled', get: (c) => c.ollama.enabled, patch: (v) => ({ ollama: { enabled: v as boolean } as AppConfig['ollama'] }) },
  { key: 'config.ollama.apiKey', sensitive: true, get: (c) => c.ollama.apiKey, patch: (v) => ({ ollama: { apiKey: v as string } as AppConfig['ollama'] }) },
  { key: 'config.deepseek.enabled', get: (c) => c.deepseek.enabled, patch: (v) => ({ deepseek: { enabled: v as boolean } as AppConfig['deepseek'] }) },
  { key: 'config.deepseek.apiKey', sensitive: true, get: (c) => c.deepseek.apiKey, patch: (v) => ({ deepseek: { apiKey: v as string } as AppConfig['deepseek'] }) },
  { key: 'config.kimi.enabled', get: (c) => c.kimi.enabled, patch: (v) => ({ kimi: { enabled: v as boolean } as AppConfig['kimi'] }) },
  { key: 'config.kimi.apiKey', sensitive: true, get: (c) => c.kimi.apiKey, patch: (v) => ({ kimi: { apiKey: v as string } as AppConfig['kimi'] }) },
  { key: 'config.kimi.region', get: (c) => c.kimi.region, patch: (v) => ({ kimi: { region: v } as AppConfig['kimi'] }) },
  { key: 'config.kimi.contextWindow', get: (c) => c.kimi.contextWindow, patch: (v) => ({ kimi: { contextWindow: v as number } as AppConfig['kimi'] }) },
  // Lista: valor ilegível volta a [] (conexão não testada) em vez de derrubar o boot.
  { key: 'config.kimi.models', get: (c) => c.kimi.models, patch: (v) => ({ kimi: { models: Array.isArray(v) ? v.filter((m) => typeof m === 'string') : [] } as AppConfig['kimi'] }) },
  { key: 'config.externalOrgInstructions', get: (c) => c.externalOrgInstructions, patch: (v) => ({ externalOrgInstructions: typeof v === 'string' ? v : '' }) },
  { key: 'config.skipPermissions', get: (c) => c.skipPermissions, patch: (v) => ({ skipPermissions: v as boolean }) },
  { key: 'config.windowsControlEnabled', get: (c) => c.windowsControlEnabled, patch: (v) => ({ windowsControlEnabled: v as boolean }) },
  { key: 'config.chromeControlEnabled', get: (c) => c.chromeControlEnabled, patch: (v) => ({ chromeControlEnabled: v as boolean }) },
  { key: 'config.chromeBridgeToken', sensitive: true, get: (c) => c.chromeBridgeToken, patch: (v) => ({ chromeBridgeToken: v as string }) },
  { key: 'config.suporteRemotoEnabled', get: (c) => c.suporteRemotoEnabled, patch: (v) => ({ suporteRemotoEnabled: v === true }) },
  { key: 'config.suporteRemotoTecnico', get: (c) => c.suporteRemotoTecnico, patch: (v) => ({ suporteRemotoTecnico: typeof v === 'string' ? v : '' }) },
  { key: 'config.secretVaultEnabled', get: (c) => c.secretVaultEnabled, patch: (v) => ({ secretVaultEnabled: v as boolean }) },
  { key: 'config.remoteToken', sensitive: true, get: (c) => c.remoteToken, patch: (v) => ({ remoteToken: v as string }) },
  { key: 'config.remoteEnabled', get: (c) => c.remoteEnabled, patch: (v) => ({ remoteEnabled: v as boolean }) },
  { key: 'config.preventSleepWhileBusy', get: (c) => c.preventSleepWhileBusy, patch: (v) => ({ preventSleepWhileBusy: v as boolean }) },
  { key: 'config.manterAcordadoTarefas', get: (c) => c.manterAcordadoTarefas, patch: (v) => ({ manterAcordadoTarefas: v as boolean }) },
  { key: 'config.ponytailLigado', get: (c) => c.ponytailLigado, patch: (v) => ({ ponytailLigado: v as boolean }) },
  { key: 'config.historicoRecenteLigado', get: (c) => c.historicoRecenteLigado, patch: (v) => ({ historicoRecenteLigado: v as boolean }) },
  { key: 'config.sugerirPlanejamento', get: (c) => c.sugerirPlanejamento, patch: (v) => ({ sugerirPlanejamento: v as boolean }) },
  { key: 'config.memorista.enabled', get: (c) => c.memorista.enabled, patch: (v) => ({ memorista: { enabled: v as boolean } as AppConfig['memorista'] }) },
  { key: 'config.memorista.model', get: (c) => c.memorista.model, patch: (v) => ({ memorista: { model: v as string } as AppConfig['memorista'] }) },
  { key: 'config.board.requirePlan', get: (c) => c.board.requirePlan, patch: (v) => ({ board: { requirePlan: v as boolean } as AppConfig['board'] }) },
  { key: 'config.board.po.enabled', get: (c) => c.board.po.enabled, patch: (v) => ({ board: { po: { enabled: v as boolean } } as AppConfig['board'] }) },
  { key: 'config.board.po.model', get: (c) => c.board.po.model, patch: (v) => ({ board: { po: { model: v as string } } as AppConfig['board'] }) },
  { key: 'config.board.scrumMaster.enabled', get: (c) => scrumMasterConfig(c.board).enabled, patch: (v) => ({ board: { scrumMaster: { enabled: v as boolean } } as AppConfig['board'] }) },
  { key: 'config.board.scrumMaster.model', get: (c) => scrumMasterConfig(c.board).model, patch: (v) => ({ board: { scrumMaster: { model: v as string } } as AppConfig['board'] }) },
  { key: 'config.board.scrumMaster.podeParar', get: (c) => scrumMasterConfig(c.board).podeParar, patch: (v) => ({ board: { scrumMaster: { podeParar: v as boolean } } as AppConfig['board'] }) },
  // Métricas de fluxo do quadro (30/11): número fora da faixa volta ao padrão, não derruba o boot.
  { key: 'config.board.flow.fazendoDias', get: (c) => boardFlowConfig(c.board).fazendoDias, patch: (v) => ({ board: { flow: { fazendoDias: diasValidos(v, DEFAULT_BOARD_FLOW.fazendoDias) } } as AppConfig['board'] }) },
  { key: 'config.board.flow.aFazerDias', get: (c) => boardFlowConfig(c.board).aFazerDias, patch: (v) => ({ board: { flow: { aFazerDias: diasValidos(v, DEFAULT_BOARD_FLOW.aFazerDias) } } as AppConfig['board'] }) },
  { key: 'config.board.flow.wip', get: (c) => boardFlowConfig(c.board).wip, patch: (v) => ({ board: { flow: { wip: diasValidos(v, DEFAULT_BOARD_FLOW.wip) } } as AppConfig['board'] }) },
  { key: 'config.handoff.leituraGuiada', get: (c) => c.handoff.leituraGuiada, patch: (v) => ({ handoff: { leituraGuiada: v as boolean } as AppConfig['handoff'] }) },
  { key: 'config.skillCatalog.tiered', get: (c) => c.skillCatalog.tiered, patch: (v) => ({ skillCatalog: { tiered: v as boolean } as AppConfig['skillCatalog'] }) },
  // Mapa (não escalar), como a lista do Automático: ajuste ilegível é descartado, não derruba o boot.
  { key: 'config.skillCatalog.overrides', get: (c) => c.skillCatalog.overrides, patch: (v) => ({ skillCatalog: { overrides: normalizeSkillOverrides(v) } as AppConfig['skillCatalog'] }) },
  { key: 'config.skillCatalog.categorias', get: (c) => c.skillCatalog.categorias, patch: (v) => ({ skillCatalog: { categorias: normalizeSkillCategorias(v) } as AppConfig['skillCatalog'] }) },
  { key: 'config.planning.model', get: (c) => c.planning.model, patch: (v) => ({ planning: { model: v as string } as AppConfig['planning'] }) },
  { key: 'config.planning.effort', get: (c) => c.planning.effort, patch: (v) => ({ planning: { effort: v as AppConfig['planning']['effort'] } as AppConfig['planning'] }) },
  { key: 'config.typesafe.enabled', get: (c) => c.typesafe.enabled, patch: (v) => ({ typesafe: { enabled: v as boolean } as AppConfig['typesafe'] }) },
  { key: 'config.typesafe.apiKey', sensitive: true, get: (c) => c.typesafe.apiKey, patch: (v) => ({ typesafe: { apiKey: v as string } as AppConfig['typesafe'] }) },
  { key: 'config.typesafe.minConfidence', get: (c) => c.typesafe.minConfidence, patch: (v) => ({ typesafe: { minConfidence: v as number } as AppConfig['typesafe'] }) },
  // Lista (não escalar): vai como JSON de array pelo mesmo encode. Valor lido que
  // não é lista de textos volta ao padrão [] em vez de derrubar o boot.
  { key: 'config.typesafe.allowedAutoModels', get: (c) => c.typesafe.allowedAutoModels, patch: (v) => ({ typesafe: { allowedAutoModels: normalizeAllowedAutoModels(v) } as AppConfig['typesafe'] }) },
  // Ausente (config de antes do seletor) ou ilegível = 'haiku', o padrão.
  { key: 'config.memorySelector', get: (c) => c.memorySelector, patch: (v) => ({ memorySelector: normalizeMemorySelector(v) }) },
  // Ausente ou fora da lista = Sonnet 5.6, o padrão.
  {
    key: 'config.autoModeClassifierModel',
    get: (c) => c.autoModeClassifierModel,
    patch: (v) => ({ autoModeClassifierModel: normalizeAutoModeClassifierModel(v) })
  }
]

/** Every KV key the config persists, in write order. Exported so a test can hold
 *  it against `PERSISTED_KEY_REGISTRY`: a field added here without a matching
 *  registry entry makes `persistedKeyDefinition` throw inside
 *  `initializeConfigPersistence` — which runs BEFORE the window is created, so the
 *  app boots into an invisible, hung process. */
export const CONFIG_PERSISTED_KEYS: readonly string[] = FIELDS.map((field) => field.key)

/**
 * Marcador one-shot da separação dos Automáticos no config do Agent Manager.
 * Antes dela, `planning.model:'auto'` decidia o esforço também, e o esforço
 * gravado era ignorado; ausente o marcador, o boot converte esse par para
 * `effort:'auto'` UMA vez e grava o marcador — senão um "Automático + Alto"
 * escolhido depois voltaria a `auto` a cada abertura do app.
 */
export const PLANNING_EFFORT_SPLIT_KEY = 'config.planning.effortSplit'

/**
 * Velocidade de leitura gravada no tempo da voz via OpenAI (removida). Só é
 * lida para migrar para `config.voice.speed` quando esta ainda não existe. A
 * chave da OpenAI (`config.openai.apiKey`) e a voz antiga não são mais lidas:
 * ficam ignoradas no banco, sem erro.
 */
export const LEGACY_VOICE_SPEED_KEY = 'config.openai.speed'
let initialized = false
let snapshot = defaultAppConfig()
let writeQueue: Promise<unknown> = Promise.resolve()
// Dedupe concorrência de boot: `configGet`/`typesafe:is-configured` podem
// chegar do renderer assim que `waitForStorageReady()` resolve — ANTES de o
// próprio boot chamar `initializeConfigPersistence()`. Sem isto, essa corrida
// fazia `loadConfig()` cair no fallback `loadLegacyConfig()` (o KV local
// antigo) e responder "TypeSafe desativado" / "sem key de voz" mesmo com as
// duas já configuradas — só sumia depois de algo chamar `getConfig()` de novo.
let initPromise: Promise<AppConfig> | null = null

function cloneConfig(config: AppConfig): AppConfig {
  return {
    ...config,
    voice: { ...config.voice },
    localSpeech: { ...config.localSpeech },
    ollama: { ...config.ollama },
    deepseek: { ...config.deepseek },
    kimi: { ...config.kimi, models: [...config.kimi.models] },
    memorista: { ...config.memorista },
    planning: { ...config.planning },
    board: { ...config.board, po: { ...config.board.po }, scrumMaster: scrumMasterConfig(config.board) },
    handoff: { ...config.handoff },
    skillCatalog: { tiered: config.skillCatalog.tiered, overrides: { ...config.skillCatalog.overrides }, categorias: [...(config.skillCatalog.categorias ?? [])] },
    typesafe: { ...config.typesafe, allowedAutoModels: [...config.typesafe.allowedAutoModels] }
  }
}

function loadLegacyConfig(): AppConfig {
  try { return parseStoredAppConfig(kvGet('config')) } catch { return defaultAppConfig() }
}

function encode(value: unknown, sensitive = false): string {
  const json = JSON.stringify(value)
  if (!sensitive || value === '') return json
  if (!safeStorage.isEncryptionAvailable()) {
    throw new StorageError('SECURE_STORAGE_UNAVAILABLE', 'A proteção de segredos do sistema não está disponível.')
  }
  return JSON.stringify({ safeStorage: safeStorage.encryptString(json).toString('base64') })
}

function decode(raw: string, sensitive = false): unknown {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!sensitive || typeof parsed !== 'object' || parsed === null || !('safeStorage' in parsed)) return parsed
    const ciphertext = (parsed as { safeStorage?: unknown }).safeStorage
    if (typeof ciphertext !== 'string') throw new Error('ciphertext inválido')
    return JSON.parse(safeStorage.decryptString(Buffer.from(ciphertext, 'base64'))) as unknown
  } catch (cause) {
    throw new StorageError('INVALID_PERSISTED_DATA', 'Campo de configuração persistido inválido.', false, { cause })
  }
}

/**
 * Segredos que estão no banco mas não decifram (a chave do Windows em
 * `Local State` foi recriada, ou a proteção está fora do ar agora). Ficam com o
 * padrão vazio na memória e NÃO são regravados vazios: se for só a proteção
 * fora do ar, o valor volta na próxima leitura. Saem da lista quando o usuário
 * grava um valor novo.
 */
let unreadableSecrets = new Set<string>()

async function writeFields(config: AppConfig, only?: Set<string>): Promise<void> {
  for (const field of FIELDS) {
    if (only && !only.has(field.key)) continue
    const value = field.get(config)
    if (unreadableSecrets.has(field.key)) {
      if (value === '') continue
      unreadableSecrets.delete(field.key)
    }
    await writePersistedKv(field.key, encode(value, field.sensitive))
  }
}

/** Lê o banco e troca o snapshot. Só roda DENTRO da `writeQueue`: assim uma
 *  leitura antiga nunca sobrescreve o que uma escrita gravou no meio dela. */
async function readConfig(): Promise<AppConfig> {
  // Uma leitura por escopo, não uma por campo: isto roda no caminho de
  // abertura do app e, com PostgreSQL remoto, cada campo custava uma ida
  // e volta à rede.
  const stored = await readPersistedKvMany([
    'config',
    ...CONFIG_PERSISTED_KEYS,
    PLANNING_EFFORT_SPLIT_KEY,
    LEGACY_VOICE_SPEED_KEY
  ])
  let next = parseStoredAppConfig(stored.get('config') ?? null)
  const missing = new Set<string>()
  const unreadable = new Set<string>()
  for (const field of FIELDS) {
    const raw = stored.get(field.key) ?? null
    if (raw === null) {
      missing.add(field.key)
      continue
    }
    // Um campo ilegível não derruba a config inteira: antes, um único token
    // que não decifrava travava as Configurações em "Campo de configuração
    // persistido inválido". Fica o padrão; segredo não é regravado vazio.
    let value: unknown
    try {
      value = decode(raw, field.sensitive)
    } catch (error) {
      console.warn(`[config] ${field.key} ilegível, usando o padrão:`, (error as { cause?: unknown }).cause ?? error)
      if (field.sensitive) unreadable.add(field.key)
      else missing.add(field.key)
      continue
    }
    next = mergeAppConfig(next, field.patch(value))
  }
  unreadableSecrets = unreadable
  if (missing.has('config.voice.speed')) next = migrateLegacySpeed(next, stored.get(LEGACY_VOICE_SPEED_KEY) ?? null)
  const splitPending = (stored.get(PLANNING_EFFORT_SPLIT_KEY) ?? null) === null
  if (splitPending) {
    const planning = migratePlanningEffort(next.planning)
    if (planning !== next.planning) {
      next = { ...next, planning }
      missing.add('config.planning.effort')
    }
  }
  if (missing.size) await writeFields(next, missing)
  // Depois do esforço: se o processo cair entre as duas escritas, a
  // migração roda de novo no próximo boot — e ela é idempotente.
  if (splitPending) await writePersistedKv(PLANNING_EFFORT_SPLIT_KEY, 'true')
  snapshot = next
  initialized = true
  return cloneConfig(snapshot)
}

/** Leva a velocidade antiga para `voice.speed`. Valor ilegível é ignorado: a
 *  migração nunca derruba o boot. */
function migrateLegacySpeed(config: AppConfig, raw: string | null): AppConfig {
  if (raw === null) return config
  try {
    const speed = decode(raw)
    if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0) return config
    return mergeAppConfig(config, { voice: { speed } })
  } catch {
    return config
  }
}

/** Dentro da fila: garante o snapshot do banco antes de uma escrita. Não usa
 *  `ensureConfigLoaded` (que entra na fila) para não travar esperando a si mesma. */
async function loadInQueue(): Promise<void> {
  if (!initialized) await readConfig()
}

export function initializeConfigPersistence(): Promise<AppConfig> {
  if (!initPromise) {
    const attempt = enqueueConfigWrite(async () => (initialized ? cloneConfig(snapshot) : readConfig()))
    initPromise = attempt
    // Falha não fica guardada: com o banco offline no boot, a promise rejeitada
    // cacheada fazia todo `configGet` falhar até reiniciar o app, mesmo depois
    // de o banco voltar.
    attempt.catch(() => {
      if (initPromise === attempt) initPromise = null
    })
  }
  return initPromise
}

/** Relê o banco mesmo com a config já carregada (change feed, troca da pasta
 *  de dados). Passa pela fila: serializa com as escritas. */
export function reloadConfigPersistence(): Promise<AppConfig> {
  return enqueueConfigWrite(readConfig)
}

/** Espera a config persistida carregar, se ainda não carregou. Quem precisa
 *  de uma resposta correta (não do fallback local) antes do boot terminar de
 *  ler o banco autoritativo chama isto antes de `loadConfig()`. */
export async function ensureConfigLoaded(): Promise<void> {
  if (initialized) return
  await initializeConfigPersistence()
}

export function isConfigLoaded(): boolean {
  return initialized
}

export function loadConfig(): AppConfig {
  if (initialized) return cloneConfig(snapshot)
  // Com backend gerenciado (PostgreSQL, mesmo offline), o SQLite legado é um
  // blob antigo: respondia TypeSafe/Windows/Chrome desligados e sem key como
  // se fosse a config real. O legado só vale quando não há backend nenhum.
  return hasConfiguredKvRepository() ? defaultAppConfig() : cloneConfig(loadLegacyConfig())
}

export function saveConfig(config: AppConfig): Promise<void> {
  return enqueueConfigWrite(async () => {
    await loadInQueue()
    const next = mergeAppConfig(defaultAppConfig(), config)
    await writeFields(next)
    snapshot = next
  })
}

export function updateConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  return enqueueConfigWrite(async () => {
    // Nunca compara com o snapshot padrão: um campo "diferente do padrão"
    // seria gravado por cima do valor real (ex.: apiKey vazia). Se a carga
    // falha, a escrita falha junto.
    await loadInQueue()
    const next = mergeAppConfig(snapshot, patch)
    const touched = new Set<string>()
    for (const field of FIELDS) {
      if (JSON.stringify(field.get(snapshot)) !== JSON.stringify(field.get(next))) touched.add(field.key)
    }
    await writeFields(next, touched)
    snapshot = next
    return cloneConfig(next)
  })
}

function enqueueConfigWrite<T>(write: () => Promise<T>): Promise<T> {
  const pending = writeQueue.then(write, write)
  writeQueue = pending.catch(() => undefined)
  return pending
}
