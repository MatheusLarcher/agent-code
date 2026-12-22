import { z } from 'zod'
import {
  AUTO_MODE_CLASSIFIER_MODELS,
  currentModelId,
  DEFAULT_AUTO_MODE_CLASSIFIER_MODEL,
  DEFAULT_CONFIG,
  DEFAULT_VOICE,
  DEFAULT_WHISPER_MODEL,
  EFFORT_LEVELS,
  isAutoEffort,
  isOpenAIVoiceId,
  isVoiceId,
  isWhisperModelId,
  KIMI_CONTEXT_WINDOWS,
  normalizeVoiceSpeed,
  PLANNING_MODELS,
  scrumMasterConfig,
  boardFlowConfig,
  SKILL_CATEGORIES,
  SKILL_TIERS,
  type AppConfig,
  type AutoModeClassifierModel,
  type SkillCatalogConfig,
  type SkillCategory,
  type SkillTier,
  type EffortChoice,
  type EffortLevel,
  type KimiConfig,
  type MemorySelectorMode,
  type PlanningConfig,
  type TranscribeEngine,
  type OpenAIVoiceId,
  type VoiceEngine,
  type VoiceId,
  type WhisperModelId
} from '../../shared/ipc'
import { StorageError } from './types'

/**
 * O bloco `planning` normalizado: modelo fora de PLANNING_MODELS ou esforço fora
 * de EFFORT_LEVELS + AUTO_EFFORT (incluindo tipo errado ou ausente) volta ao padrão, campo a
 * campo. Normaliza em vez de rejeitar, ao contrário dos outros grupos: um id de
 * modelo que saiu da lista (troca de catálogo) não é corrupção, e cada campo é
 * aplicado sozinho no boot — rejeitar ali derrubaria a abertura do app.
 */
export function normalizePlanningConfig(value: { model?: unknown; effort?: unknown } | undefined): PlanningConfig {
  const model = typeof value?.model === 'string' ? currentModelId(value.model) : value?.model
  const effort = value?.effort
  return {
    model:
      typeof model === 'string' && PLANNING_MODELS.some((option) => option.id === model)
        ? model
        : DEFAULT_CONFIG.planning.model,
    effort:
      typeof effort === 'string' && (EFFORT_LEVELS.includes(effort as EffortLevel) || isAutoEffort(effort))
        ? (effort as EffortChoice)
        : DEFAULT_CONFIG.planning.effort
  }
}

/**
 * A lista de modelos do Automático (`typesafe.allowedAutoModels`) lida do banco.
 * Não-array ou qualquer item que não seja texto não vazio → `[]` (o padrão: sem
 * restrição), em vez de lançar: cada campo é aplicado sozinho no boot, e lançar
 * ali derrubaria a abertura do app. Repetidos saem; a ordem fica.
 */
export function normalizeAllowedAutoModels(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  if (!value.every((item): item is string => typeof item === 'string' && item.trim().length > 0)) return []
  // Modelo aposentado na lista vira o substituto (GPT-5.6 → GPT-6).
  return [...new Set(value.map(currentModelId))]
}

/**
 * Os ajustes por skill (`skillCatalog.overrides`) lidos do banco: entrada com
 * nível ou categoria fora das listas é descartada, em vez de lançar — cada campo
 * é aplicado sozinho no boot, e lançar ali derrubaria a abertura do app.
 */
export function normalizeSkillOverrides(value: unknown): SkillCatalogConfig['overrides'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: SkillCatalogConfig['overrides'] = {}
  for (const [name, choice] of Object.entries(value as Record<string, unknown>)) {
    const c = choice as { tier?: unknown; category?: unknown } | null
    if (!name.trim() || !c || typeof c !== 'object') continue
    // 'critical' é o nome antigo do nível alto: migra em vez de descartar o ajuste.
    const tier = c.tier === 'critical' ? 'high' : c.tier
    // Categoria livre: a de fábrica ou uma criada pelo usuário na tela de skills (02/12).
    const category = typeof c.category === 'string' ? c.category.trim().slice(0, CATEGORIA_MAX) : ''
    if (!SKILL_TIERS.includes(tier as SkillTier) || !category) continue
    out[name] = { tier: tier as SkillTier, category }
  }
  return out
}

/** Tamanho máximo do nome de uma categoria de skill. */
export const CATEGORIA_MAX = 40

/** As categorias criadas pelo usuário lidas do banco: textos, sem repetir as de fábrica nem entre si. */
export function normalizeSkillCategorias(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const vistas = new Set<string>(SKILL_CATEGORIES.map((c) => c.toLowerCase()))
  const out: string[] = []
  for (const v of value) {
    const nome = typeof v === 'string' ? v.trim().slice(0, CATEGORIA_MAX) : ''
    if (!nome || vistas.has(nome.toLowerCase())) continue
    vistas.add(nome.toLowerCase())
    out.push(nome)
  }
  return out.slice(0, 50)
}

/**
 * O seletor de memória lido do banco ou do patch: só 'typesafe' escolhe o
 * TypeSafe; qualquer outro valor (ausente, tipo errado, nome desconhecido) vira
 * 'haiku', o padrão — normaliza em vez de lançar, como os campos acima.
 */
export function normalizeMemorySelector(value: unknown): MemorySelectorMode {
  return value === 'typesafe' || value === 'busca' ? value : 'haiku'
}

/** O modelo do classificador do modo auto: fora da lista vira o padrão, sem lançar. */
export function normalizeAutoModeClassifierModel(value: unknown): AutoModeClassifierModel {
  const id = typeof value === 'string' ? currentModelId(value) : value
  return AUTO_MODE_CLASSIFIER_MODELS.some((option) => option.id === id)
    ? (id as AutoModeClassifierModel)
    : DEFAULT_AUTO_MODE_CLASSIFIER_MODEL
}

/** Observador salvo com modelo aposentado passa ao substituto (Sonnet 5.5 → 5.6). */
function comModeloAtual<T extends { model: string }>(config: T): T {
  return { ...config, model: currentModelId(config.model) }
}

const partialConfigSchema = z
  .object({
    voice: z
      .object({
        // Voz fora da lista (ex.: uma voz antiga da OpenAI) volta ao padrão em
        // vez de derrubar o boot; velocidade é presa ao intervalo do Kokoro.
        voice: z.string().transform((v): VoiceId => (isVoiceId(v) ? v : DEFAULT_VOICE)).optional(),
        speed: z.number().finite().positive().transform(normalizeVoiceSpeed).optional(),
        engine: z.unknown().transform((v): VoiceEngine => (v === 'openai' ? 'openai' : 'offline')).optional(),
        openaiVoice: z.unknown().transform((v): OpenAIVoiceId => (isOpenAIVoiceId(v) ? v : 'marin')).optional(),
        openaiKey: z.string().trim().max(500).optional(),
        // Modelo desconhecido (perfil removido, valor corrompido) volta ao padrão.
        whisperModel: z
          .unknown()
          .transform((v): WhisperModelId => (isWhisperModelId(v) ? v : DEFAULT_WHISPER_MODEL))
          .optional()
      })
      .strict()
      .optional(),
    // 'cloud' (OpenAI, removido) é aceito só para migrar: vira o Whisper local.
    transcribeEngine: z
      .enum(['whisper', 'local', 'cloud'])
      .transform((v): TranscribeEngine => (v === 'cloud' ? 'whisper' : v))
      .optional(),
    localSpeech: z.object({ model: z.string().min(1).optional() }).strict().optional(),
    ollama: z.object({ enabled: z.boolean().optional(), apiKey: z.string().optional() }).strict().optional(),
    deepseek: z.object({ enabled: z.boolean().optional(), apiKey: z.string().optional() }).strict().optional(),
    // Região/janela fora do conjunto voltam ao padrão em vez de derrubar o boot.
    kimi: z
      .object({
        enabled: z.boolean().optional(),
        apiKey: z.string().optional(),
        region: z.unknown().transform((v): KimiConfig['region'] => (v === 'cn' ? 'cn' : 'intl')).optional(),
        contextWindow: z
          .unknown()
          .transform((v): number => ((KIMI_CONTEXT_WINDOWS as readonly unknown[]).includes(v) ? (v as number) : KIMI_CONTEXT_WINDOWS[0]))
          .optional(),
        models: z.array(z.string().min(1)).optional()
      })
      .strict()
      .optional(),
    externalOrgInstructions: z.string().optional(),
    skipPermissions: z.boolean().optional(),
    windowsControlEnabled: z.boolean().optional(),
    chromeControlEnabled: z.boolean().optional(),
    chromeBridgeToken: z.string().optional(),
    suporteRemotoEnabled: z.boolean().optional(),
    suporteRemotoTecnico: z.string().optional(),
    // A chave da equipe saiu do suporte: config antiga ou backup que ainda a traga é aceita e descartada no merge.
    suporteRemotoChave: z.unknown().optional(),
    secretVaultEnabled: z.boolean().optional(),
    remoteToken: z.string().optional(),
    remoteEnabled: z.boolean().optional(),
    preventSleepWhileBusy: z.boolean().optional(),
    manterAcordadoTarefas: z.boolean().optional(),
    ponytailLigado: z.boolean().optional(),
    historicoRecenteLigado: z.boolean().optional(),
    sugerirPlanejamento: z.boolean().optional(),
    // O vigia saiu do app: config antiga ou backup que ainda o traga é aceito e descartado no merge.
    vigia: z.object({ enabled: z.boolean().optional(), model: z.string().min(1).optional() }).strict().optional(),
    memorista: z.object({ enabled: z.boolean().optional(), model: z.string().min(1).optional(), bibliotecario: z.enum(['desligado', 'simulacao', 'ligado']).optional() }).strict().optional(),
    // Valores soltos de propósito: quem valida é `normalizePlanningConfig`, que
    // devolve o padrão em vez de lançar (ver o comentário dela).
    planning: z.object({ model: z.unknown().optional(), effort: z.unknown().optional() }).strict().optional(),
    board: z
      .object({
        requirePlan: z.boolean().optional(),
        po: z.object({ enabled: z.boolean().optional(), model: z.string().min(1).optional() }).strict().optional(),
        scrumMaster: z
          .object({ enabled: z.boolean().optional(), model: z.string().min(1).optional(), podeParar: z.boolean().optional() })
          .strict()
          .optional(),
        flow: z
          .object({ fazendoDias: z.number().int().min(1).max(60).optional(), aFazerDias: z.number().int().min(1).max(60).optional(), wip: z.number().int().min(1).max(60).optional() })
          .strict()
          .optional()
      })
      .strict()
      .optional(),
    // O interruptor `ciclo` saiu do app: config antiga ainda o traz. Descartado
    // ANTES do `.strict()` — senão a config inteira cairia no padrão e o usuário
    // perderia os ajustes. As outras chaves continuam estritas.
    handoff: z
      .preprocess(
        (value) => {
          if (!value || typeof value !== 'object' || Array.isArray(value) || !('ciclo' in value)) return value
          const { ciclo: _removed, ...rest } = value as Record<string, unknown>
          return rest
        },
        z.object({ leituraGuiada: z.boolean().optional() }).strict()
      )
      .optional(),
    skillCatalog: z
      .object({
        tiered: z.boolean().optional(),
        overrides: z
          .record(
            z.string().min(1),
            z.object({ tier: z.enum(SKILL_TIERS as [SkillTier, ...SkillTier[]]), category: z.string().trim().min(1).max(CATEGORIA_MAX) }).strict()
          )
          .optional(),
        categorias: z.array(z.string().trim().min(1).max(CATEGORIA_MAX)).max(50).optional()
      })
      .strict()
      .optional(),
    typesafe: z
      .object({
        enabled: z.boolean().optional(),
        apiKey: z.string().optional(),
        // Fora de 0..1 o limiar não significa nada: ou cala o serviço para
        // sempre, ou deixa passar decisão que ele próprio diz ser um chute.
        minConfidence: z.number().min(0).max(1).optional(),
        allowedAutoModels: z.array(z.string().min(1)).optional()
      })
      .strict()
      .optional(),
    // Solto de propósito: quem valida é `normalizeMemorySelector` (valor
    // inválido vira 'haiku' em vez de derrubar a config inteira).
    memorySelector: z.unknown().optional(),
    // Idem: `normalizeAutoModeClassifierModel` devolve o padrão em vez de lançar.
    autoModeClassifierModel: z.unknown().optional()
  })
  .strict()

/**
 * Opções que saíram das Configurações (03/12) e valem SEMPRE desligadas, qualquer
 * que seja o valor guardado ou o patch recebido: o catálogo de skills em níveis
 * (`skillCatalog.tiered`) e o Scrum Master poder parar um envio
 * (`board.scrumMaster.podeParar`). As chaves continuam no schema e no banco — a
 * lógica delas não foi removida, só não há mais como ligá-las. Toda leitura da
 * config passa por `defaultAppConfig` ou `mergeAppConfig`, então é aqui que o
 * valor é forçado.
 */
const RETIRADAS = { tiered: false, podeParar: false } as const

export function defaultAppConfig(): AppConfig {
  return {
    ...DEFAULT_CONFIG,
    voice: { ...DEFAULT_CONFIG.voice },
    localSpeech: { ...DEFAULT_CONFIG.localSpeech },
    ollama: { ...DEFAULT_CONFIG.ollama },
    deepseek: { ...DEFAULT_CONFIG.deepseek },
    kimi: { ...DEFAULT_CONFIG.kimi, models: [...DEFAULT_CONFIG.kimi.models] },
    memorista: { ...DEFAULT_CONFIG.memorista },
    planning: { ...DEFAULT_CONFIG.planning },
    board: {
      ...DEFAULT_CONFIG.board,
      po: { ...DEFAULT_CONFIG.board.po },
      scrumMaster: { ...scrumMasterConfig(DEFAULT_CONFIG.board), podeParar: RETIRADAS.podeParar }
    },
    handoff: { ...DEFAULT_CONFIG.handoff },
    skillCatalog: { tiered: RETIRADAS.tiered, overrides: {}, categorias: [] },
    // A lista é copiada: o spread raso dividiria o array com DEFAULT_CONFIG.
    typesafe: { ...DEFAULT_CONFIG.typesafe, allowedAutoModels: [...DEFAULT_CONFIG.typesafe.allowedAutoModels] }
  }
}

export function mergeAppConfig(current: AppConfig, patch: unknown): AppConfig {
  const parsed = partialConfigSchema.safeParse(patch)
  if (!parsed.success) {
    throw new StorageError('INVALID_PERSISTED_DATA', 'Configuração do Agent Code inválida.', false, {
      cause: parsed.error
    })
  }
  const { vigia: _vigiaRemovido, suporteRemotoChave: _chaveRemovida, ...data } = parsed.data
  return {
    ...current,
    ...data,
    voice: { ...current.voice, ...(parsed.data.voice ?? {}) },
    localSpeech: { ...current.localSpeech, ...(parsed.data.localSpeech ?? {}) },
    ollama: { ...current.ollama, ...(parsed.data.ollama ?? {}) },
    deepseek: { ...current.deepseek, ...(parsed.data.deepseek ?? {}) },
    kimi: (() => {
      const kimi = { ...current.kimi, ...(parsed.data.kimi ?? {}) }
      return { ...kimi, models: [...kimi.models] }
    })(),
    externalOrgInstructions: parsed.data.externalOrgInstructions ?? current.externalOrgInstructions,
    memorista: comModeloAtual({ ...current.memorista, ...(parsed.data.memorista ?? {}) }),
    planning: normalizePlanningConfig({ ...current.planning, ...(parsed.data.planning ?? {}) }),
    // `po` é aninhado: o spread raso do `board` apagaria o modelo ao gravar só
    // o interruptor (mesma armadilha do merge aninhado do `voice`).
    board: {
      ...current.board,
      ...(parsed.data.board ?? {}),
      po: comModeloAtual({ ...current.board.po, ...(parsed.data.board?.po ?? {}) }),
      // O SM também: gravar só o interruptor não pode apagar o modelo.
      scrumMaster: comModeloAtual({
        ...scrumMasterConfig(current.board),
        ...(parsed.data.board?.scrumMaster ?? {}),
        podeParar: RETIRADAS.podeParar
      }),
      // Fluxo também: gravar um dos limites não pode apagar os outros.
      flow: { ...boardFlowConfig(current.board), ...(parsed.data.board?.flow ?? {}) }
    },
    handoff: { ...current.handoff, ...(parsed.data.handoff ?? {}) },
    // `overrides` é o mapa inteiro de ajustes (o editor grava todos de uma vez).
    skillCatalog: {
      tiered: RETIRADAS.tiered,
      overrides: { ...(parsed.data.skillCatalog?.overrides ?? current.skillCatalog.overrides) },
      categorias: normalizeSkillCategorias(parsed.data.skillCatalog?.categorias ?? current.skillCatalog.categorias)
    },
    typesafe: (() => {
      const typesafe = { ...current.typesafe, ...(parsed.data.typesafe ?? {}) }
      return { ...typesafe, allowedAutoModels: normalizeAllowedAutoModels(typesafe.allowedAutoModels) }
    })(),
    memorySelector: normalizeMemorySelector(
      parsed.data.memorySelector === undefined ? current.memorySelector : parsed.data.memorySelector
    ),
    autoModeClassifierModel: normalizeAutoModeClassifierModel(
      parsed.data.autoModeClassifierModel === undefined
        ? current.autoModeClassifierModel
        : parsed.data.autoModeClassifierModel
    )
  }
}

export function parseStoredAppConfig(raw: string | null): AppConfig {
  if (!raw) return defaultAppConfig()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (cause) {
    throw new StorageError('INVALID_PERSISTED_DATA', 'Configuração persistida não é um JSON válido.', false, {
      cause
    })
  }
  return mergeAppConfig(defaultAppConfig(), migrateLegacyVoice(parsed))
}

/**
 * O blob antigo trazia `openai: { apiKey, voice, speed }` (voz via OpenAI, já
 * removida). A chave e a voz da OpenAI são descartadas — nenhuma delas existe no
 * motor local; a velocidade continua valendo. Sem isso o schema estrito
 * rejeitaria o blob e a config inteira cairia.
 */
export function migrateLegacyVoice(parsed: unknown): unknown {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !('openai' in parsed)) return parsed
  const { openai, ...rest } = parsed as Record<string, unknown>
  const speed = typeof openai === 'object' && openai !== null ? (openai as { speed?: unknown }).speed : undefined
  if (rest.voice !== undefined || typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0) return rest
  return { ...rest, voice: { speed } }
}
