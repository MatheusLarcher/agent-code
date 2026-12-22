import { describe, expect, it } from 'vitest'
import { PERSISTENCE_INVENTORY } from './inventory'
import {
  PERSISTED_KEY_REGISTRY,
  isRegisteredPersistedKey,
  migrationScopeForUnknownKey,
  persistedKeyDefinition
} from './keyRegistry'

const EXPECTED_KEYS = [
  'agentcode.claude-account-credentials.v1',
  'agentcode.claude-accounts.v1',
  'agentcode.clone-root.v1',
  'agentcode.conversations.legacy-checked.v1',
  'agentcode.conversations.v1',
  'agentcode.github-auth.v1',
  'agentcode.micId',
  'agentcode.pgraph.hidden-kinds.v1',
  'agentcode.pgraph.hidden-types.v1',
  'agentcode.po-authorizations.v1',
  'agentcode.secret-vault-mirror.v1',
  'agentcode.suporte-credencial.v1',
  'agentcode.suporte-historico.v1',
  'agentcode.suporte-sessao.v1',
  'agentcode.typesafe.usage.v1',
  'agentcode.ui.v1',
  'agentcode.usage-limits.v1',
  'codexAuth',
  'config',
  'config.autoModeClassifierModel',
  'config.board.flow.aFazerDias',
  'config.board.flow.fazendoDias',
  'config.board.flow.wip',
  'config.board.po.enabled',
  'config.board.po.model',
  'config.board.requirePlan',
  'config.board.scrumMaster.enabled',
  'config.board.scrumMaster.model',
  'config.board.scrumMaster.podeParar',
  'config.chromeBridgeToken',
  'config.chromeControlEnabled',
  'config.deepseek.apiKey',
  'config.deepseek.enabled',
  'config.externalOrgInstructions',
  'config.handoff.leituraGuiada',
  'config.historicoRecenteLigado',
  'config.kimi.apiKey',
  'config.kimi.contextWindow',
  'config.kimi.enabled',
  'config.kimi.models',
  'config.kimi.region',
  'config.localSpeech.model',
  'config.manterAcordadoTarefas',
  'config.memorista.enabled',
  'config.memorista.model',
  'config.memorySelector',
  'config.ollama.apiKey',
  'config.ollama.enabled',
  'config.openai.speed',
  'config.planning.effort',
  'config.planning.effortSplit',
  'config.planning.model',
  'config.ponytailLigado',
  'config.preventSleepWhileBusy',
  'config.remoteEnabled',
  'config.remoteToken',
  'config.secretVaultEnabled',
  'config.skillCatalog.categorias',
  'config.skillCatalog.overrides',
  'config.skillCatalog.tiered',
  'config.skipPermissions',
  'config.sugerirPlanejamento',
  'config.suporteRemotoEnabled',
  'config.suporteRemotoTecnico',
  'config.transcribeEngine',
  'config.typesafe.allowedAutoModels',
  'config.typesafe.apiKey',
  'config.typesafe.enabled',
  'config.typesafe.minConfidence',
  'config.voice.engine',
  'config.voice.openaiKey',
  'config.voice.openaiVoice',
  'config.voice.speed',
  'config.voice.voice',
  'config.voice.whisperModel',
  'config.windowsControlEnabled',
  'memory-curator:cursors',
  'memory-curator:last-run-at'
]

describe('registro de persistência', () => {
  it('declara exatamente as chaves persistentes atuais', () => {
    expect(Object.keys(PERSISTED_KEY_REGISTRY).sort()).toEqual(EXPECTED_KEYS)
  })

  it('mantém inventário único e cobre todas as chaves registradas', () => {
    const ids = PERSISTENCE_INVENTORY.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)

    const inventoriedKeys = new Set(PERSISTENCE_INVENTORY.flatMap((item) => item.keys ?? []))
    expect([...inventoriedKeys].sort()).toEqual(EXPECTED_KEYS)
  })

  it('expõe escopo e rejeita chave nova sem classificação', () => {
    expect(isRegisteredPersistedKey('codexAuth')).toBe(true)
    expect(persistedKeyDefinition('codexAuth')).toMatchObject({ scope: 'device', sensitive: true })
    expect(() => persistedKeyDefinition('nova-chave')).toThrow('sem escopo declarado')
    // A chave da DeepSeek fica só nesta máquina e marcada sensível, como a do Ollama.
    expect(persistedKeyDefinition('config.deepseek.apiKey')).toMatchObject({ scope: 'device', sensitive: true, store: 'local' })
    expect(persistedKeyDefinition('config.deepseek.enabled')).toMatchObject({ scope: 'device', store: 'local' })
  })

  it('preserva chave desconhecida de migração no escopo do dispositivo', () => {
    expect(migrationScopeForUnknownKey()).toBe('device')
  })
})
