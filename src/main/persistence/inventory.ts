import type { KvScope, StorageBackend } from './types'

export type PersistenceSurface =
  | 'bootstrap'
  | 'main-kv'
  | 'conversation-store'
  | 'renderer-local-storage'
  | 'filesystem'
  | 'agent-sdk'
  | 'export'

export interface PersistenceInventoryItem {
  id: string
  owner: string
  surface: PersistenceSurface
  postgresScope: KvScope | 'shared-record' | 'local-only' | 'derived'
  authoritativeInPostgresMode: StorageBackend | 'filesystem' | 'bootstrap'
  keys?: readonly string[]
}

export const PERSISTENCE_INVENTORY: readonly PersistenceInventoryItem[] = [
  {
    id: 'backend-bootstrap',
    owner: 'src/main/persistence/bootstrapStore.ts',
    surface: 'bootstrap',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'bootstrap'
  },
  {
    id: 'cache-pointer',
    owner: 'src/main/store.ts',
    surface: 'filesystem',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'filesystem'
  },
  {
    id: 'app-config',
    owner: 'src/main/config.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: [
      'config',
      'config.voice.voice',
      'config.voice.engine',
      'config.voice.openaiVoice',
      'config.voice.openaiKey',
      'config.voice.speed',
      'config.voice.whisperModel',
      'config.openai.speed',
      'config.transcribeEngine',
      'config.localSpeech.model',
      'config.ollama.enabled',
      'config.ollama.apiKey',
      'config.deepseek.enabled',
      'config.deepseek.apiKey',
      'config.kimi.enabled',
      'config.kimi.apiKey',
      'config.kimi.region',
      'config.kimi.contextWindow',
      'config.kimi.models',
      'config.externalOrgInstructions',
      'config.skipPermissions',
      'config.windowsControlEnabled',
      'config.chromeControlEnabled',
      'config.chromeBridgeToken',
      'config.suporteRemotoEnabled',
      'config.suporteRemotoTecnico',
      'config.secretVaultEnabled',
      'config.remoteToken',
      'config.remoteEnabled',
      'config.preventSleepWhileBusy',
      'config.manterAcordadoTarefas',
      'config.ponytailLigado',
      'config.historicoRecenteLigado',
      'config.sugerirPlanejamento',
      'config.memorista.enabled',
      'config.memorista.model',
      'config.board.requirePlan',
      'config.board.po.enabled',
      'config.board.po.model',
      'config.board.scrumMaster.enabled',
      'config.board.scrumMaster.model',
      'config.board.scrumMaster.podeParar',
      'config.board.flow.fazendoDias',
      'config.board.flow.aFazerDias',
      'config.board.flow.wip',
      'config.handoff.leituraGuiada',
      'config.skillCatalog.tiered',
      'config.skillCatalog.overrides',
      'config.skillCatalog.categorias',
      'config.planning.model',
      'config.planning.effort',
      'config.planning.effortSplit',
      'config.typesafe.enabled',
      'config.typesafe.apiKey',
      'config.typesafe.minConfidence',
      'config.typesafe.allowedAutoModels',
      'config.memorySelector',
      'config.autoModeClassifierModel'
    ]
  },
  {
    id: 'typesafe-usage',
    owner: 'src/main/typesafe/usage.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.typesafe.usage.v1']
  },
  {
    // Lista das contas Claude (sem token: a credencial fica na pasta local de
    // cada conta, em agent-code-local/claude-accounts/<id>).
    id: 'claude-accounts',
    owner: 'src/main/accounts/registry.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.claude-accounts.v1']
  },
  {
    // Credencial de cada conta extra, cifrada pelo safeStorage (DPAPI), para
    // recriar a pasta da conta no boot se ela sumir.
    id: 'claude-account-credentials',
    owner: 'src/main/accounts/accountBackup.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.claude-account-credentials.v1']
  },
  {
    id: 'codex-auth',
    owner: 'src/main/codexAuth.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['codexAuth']
  },
  {
    id: 'github-auth',
    owner: 'src/main/github/githubAuthStore.ts',
    surface: 'main-kv',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'sqlite',
    keys: ['agentcode.github-auth.v1']
  },
  {
    id: 'clone-root',
    owner: 'src/main/github/cloneRoot.ts',
    surface: 'main-kv',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'sqlite',
    keys: ['agentcode.clone-root.v1']
  },
  {
    // Histórico das máquinas do suporte remoto: só deste PC do técnico.
    id: 'suporte-historico',
    owner: 'src/main/suporteRemoto/historico.ts',
    surface: 'main-kv',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'sqlite',
    keys: ['agentcode.suporte-historico.v1']
  },
  {
    // Credencial do suporte remoto, cifrada pelo safeStorage: só abre nesta máquina.
    id: 'suporte-credencial',
    owner: 'src/main/suporteRemoto/credencial.ts',
    surface: 'main-kv',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'sqlite',
    keys: ['agentcode.suporte-credencial.v1']
  },
  {
    // Sessão de suporte aberta, cifrada pelo safeStorage: o app retoma depois de reiniciar.
    id: 'suporte-sessao',
    owner: 'src/main/suporteRemoto/sessaoGuardada.ts',
    surface: 'main-kv',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'sqlite',
    keys: ['agentcode.suporte-sessao.v1']
  },
  {
    // Chave E senhas no mesmo arquivo, dentro da pasta de dados: separá-los
    // faria uma migração levar um e deixar o outro, e sem o par não há resgate.
    id: 'secret-vault',
    owner: 'src/main/memory/secretVault.ts',
    surface: 'filesystem',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'filesystem'
  },
  {
    // Cópia do cofre no banco. Existe para migração: qualquer uma das duas
    // cópias (arquivo ou banco) sozinha reabre todas as senhas.
    id: 'secret-vault-mirror',
    owner: 'src/main/memory/vaultMirror.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.secret-vault-mirror.v1']
  },
  {
    id: 'memory-curator-state',
    owner: 'src/main/memoryCurator.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['memory-curator:last-run-at', 'memory-curator:cursors']
  },
  {
    id: 'po-authorizations',
    owner: 'src/main/po/poAuthorizationBoot.ts',
    surface: 'main-kv',
    postgresScope: 'global',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.po-authorizations.v1']
  },
  {
    id: 'renderer-ui-state',
    owner: 'src/renderer/src/storage.ts',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.ui.v1', 'agentcode.usage-limits.v1']
  },
  {
    id: 'project-graph-state',
    owner: 'src/renderer/src/components/ProjectGraph.tsx',
    surface: 'main-kv',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.pgraph.hidden-types.v1', 'agentcode.pgraph.hidden-kinds.v1']
  },
  {
    id: 'rendered-conversations',
    owner: 'src/main/projectStore.ts',
    surface: 'conversation-store',
    postgresScope: 'shared-record',
    authoritativeInPostgresMode: 'postgres'
  },
  {
    id: 'legacy-renderer-state',
    owner: 'src/renderer/src/storage.ts',
    surface: 'renderer-local-storage',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.conversations.v1', 'agentcode.conversations.legacy-checked.v1']
  },
  {
    id: 'microphone-selection',
    owner: 'src/renderer/src/components/Composer.tsx',
    surface: 'renderer-local-storage',
    postgresScope: 'device',
    authoritativeInPostgresMode: 'postgres',
    keys: ['agentcode.micId']
  },
  {
    id: 'agent-sdk-transcripts',
    owner: '@anthropic-ai/claude-agent-sdk SessionStore',
    surface: 'agent-sdk',
    postgresScope: 'shared-record',
    authoritativeInPostgresMode: 'postgres'
  },
  {
    id: 'agent-task-files',
    owner: 'src/main/sessionTasks.ts',
    surface: 'agent-sdk',
    postgresScope: 'derived',
    authoritativeInPostgresMode: 'filesystem'
  },
  {
    id: 'memory-markdown',
    owner: 'src/main/memoryIndex.ts',
    surface: 'filesystem',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'filesystem'
  },
  {
    id: 'cache-skills',
    owner: 'src/main/skillManager.ts',
    surface: 'filesystem',
    postgresScope: 'local-only',
    authoritativeInPostgresMode: 'filesystem'
  },
  {
    id: 'conversation-parquet',
    owner: 'src/main/conversationParquet.ts',
    surface: 'export',
    postgresScope: 'derived',
    authoritativeInPostgresMode: 'postgres'
  }
]
