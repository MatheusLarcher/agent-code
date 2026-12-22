import { PERSISTED_KEY_REGISTRY, type RegisteredPersistedKey } from '../persistence/keyRegistry'
import type { BackupGroup, ExclusionReason } from './inventory'

/**
 * As chaves de configuração (keyRegistry.ts) e o que o backup faz com cada uma.
 *
 * O backup lê e grava chave a chave pelo `kvFacade` — não importa se a chave mora
 * no `config.db` desta máquina ou no banco. Chave com `secret` é guardada cifrada
 * pelo sistema e só abre nesta máquina: no backup ela vai decifrada (dentro do
 * arquivo, que pode ter senha) e é cifrada de novo ao restaurar.
 */

/** Como o segredo de uma chave está guardado, para o backup saber abrir e fechar. */
export type SecretEncoding =
  /** `{"safeStorage":"<base64>"}` — campos sensíveis da configuração (config.ts). */
  | 'config'
  /** `{"enc":"<base64>"}` — login do ChatGPT (codexAuth.ts). */
  | 'codex'

export type KeyClass =
  | { kind: 'dado'; group: BackupGroup; secret?: SecretEncoding }
  | { kind: 'fora'; reason: ExclusionReason; note: string }

const cfg: KeyClass = { kind: 'dado', group: 'memorias-cofre' }
const cfgSecret: KeyClass = { kind: 'dado', group: 'memorias-cofre', secret: 'config' }
const skills: KeyClass = { kind: 'dado', group: 'extras' }
const out = (reason: ExclusionReason, note: string): KeyClass => ({ kind: 'fora', reason, note })

export const KEY_INVENTORY: Readonly<Record<RegisteredPersistedKey, KeyClass>> = {
  config: out('legado', 'Configuração antiga num bloco só; já migrada para as chaves config.*'),
  'config.voice.voice': cfg,
  'config.voice.engine': cfg,
  'config.voice.openaiVoice': cfg,
  'config.voice.openaiKey': cfgSecret,
  'config.voice.speed': cfg,
  'config.voice.whisperModel': cfg,
  'config.openai.speed': out('legado', 'Só lida uma vez para migrar a velocidade da voz'),
  'config.transcribeEngine': cfg,
  'config.localSpeech.model': cfg,
  'config.ollama.enabled': cfg,
  'config.ollama.apiKey': cfgSecret,
  'config.deepseek.enabled': cfg,
  'config.deepseek.apiKey': cfgSecret,
  'config.kimi.enabled': cfg,
  'config.kimi.apiKey': cfgSecret,
  'config.kimi.region': cfg,
  'config.kimi.contextWindow': cfg,
  'config.kimi.models': cfg,
  'config.externalOrgInstructions': cfg,
  'config.skipPermissions': cfg,
  'config.windowsControlEnabled': cfg,
  'config.chromeControlEnabled': cfg,
  'config.chromeBridgeToken': out('nao-portavel', 'Liga a extensão do Chrome a esta instalação; é gerado de novo'),
  'config.suporteRemotoEnabled': cfg,
  'config.suporteRemotoTecnico': cfg,
  'config.secretVaultEnabled': cfg,
  'config.remoteToken': out('decisao', 'Pareamento do celular: refeito depois de restaurar'),
  'config.remoteEnabled': out('decisao', 'Pareamento do celular: refeito depois de restaurar'),
  'config.preventSleepWhileBusy': cfg,
  'config.manterAcordadoTarefas': cfg,
  'config.ponytailLigado': cfg,
  'config.historicoRecenteLigado': cfg,
  'config.sugerirPlanejamento': cfg,
  'config.memorista.enabled': cfg,
  'config.memorista.model': cfg,
  'config.board.requirePlan': cfg,
  'config.board.po.enabled': cfg,
  'config.board.po.model': cfg,
  'config.board.scrumMaster.enabled': cfg,
  'config.board.scrumMaster.model': cfg,
  'config.board.scrumMaster.podeParar': cfg,
  'config.board.flow.fazendoDias': cfg,
  'config.board.flow.aFazerDias': cfg,
  'config.board.flow.wip': cfg,
  'config.handoff.leituraGuiada': cfg,
  'config.skillCatalog.tiered': skills,
  'config.skillCatalog.overrides': skills,
  'config.skillCatalog.categorias': skills,
  'config.planning.model': cfg,
  'config.planning.effort': cfg,
  'config.planning.effortSplit': cfg,
  'config.typesafe.enabled': cfg,
  'config.typesafe.apiKey': cfgSecret,
  'config.typesafe.minConfidence': cfg,
  'config.typesafe.allowedAutoModels': cfg,
  'config.memorySelector': cfg,
  'config.autoModeClassifierModel': cfg,
  'agentcode.typesafe.usage.v1': out('instalacao', 'Contagem de uso desta máquina'),
  codexAuth: { kind: 'dado', group: 'memorias-cofre', secret: 'codex' },
  'agentcode.github-auth.v1': out('nao-portavel', 'Cifrado por esta máquina; basta conectar o GitHub de novo'),
  'agentcode.clone-root.v1': out('instalacao', 'Pasta desta máquina onde os projetos do GitHub são copiados'),
  'agentcode.suporte-historico.v1': cfg,
  'agentcode.suporte-credencial.v1': out('nao-portavel', 'Cifrada por esta máquina; os clientes confiam neste PC, não em outro'),
  'agentcode.suporte-sessao.v1': out('nao-portavel', 'Sessão de suporte aberta, cifrada por esta máquina; só serve para retomar aqui'),
  'agentcode.claude-accounts.v1': cfg,
  'agentcode.claude-account-credentials.v1': out('nao-portavel', 'Cópia cifrada por esta máquina; o login viaja pelos arquivos de cada conta'),
  'agentcode.secret-vault-mirror.v1': out('derivado', 'Cópia do cofre no banco; o cofre vai pelo arquivo e a cópia é refeita'),
  'memory-curator:last-run-at': out('instalacao', 'Quando o curador rodou nesta máquina'),
  'memory-curator:cursors': out('instalacao', 'Até onde o curador já leu cada conversa nesta máquina'),
  'agentcode.po-authorizations.v1': { kind: 'dado', group: 'conversas' },
  'agentcode.ui.v1': cfg,
  'agentcode.usage-limits.v1': out('cache', 'Última leitura de consumo das contas'),
  'agentcode.pgraph.hidden-types.v1': cfg,
  'agentcode.pgraph.hidden-kinds.v1': cfg,
  'agentcode.conversations.v1': out('legado', 'Conversas antigas do navegador, já migradas'),
  'agentcode.conversations.legacy-checked.v1': out('legado', 'Marcador da migração antiga'),
  'agentcode.micId': out('nao-portavel', 'Microfone deste computador')
}

/** As chaves que um grupo leva no backup. */
export function keysOfGroup(group: BackupGroup): RegisteredPersistedKey[] {
  return (Object.keys(KEY_INVENTORY) as RegisteredPersistedKey[]).filter((key) => {
    const cls = KEY_INVENTORY[key]
    return cls.kind === 'dado' && cls.group === group
  })
}

/** Como abrir o segredo de uma chave; `null` = o valor não é segredo cifrado pelo sistema. */
export function secretEncodingOf(key: RegisteredPersistedKey): SecretEncoding | null {
  const cls = KEY_INVENTORY[key]
  return cls.kind === 'dado' ? cls.secret ?? null : null
}

/** Chave marcada como sensível no registro mas que o backup levaria sem saber abrir. */
export function sensitiveKeysWithoutEncoding(): string[] {
  return (Object.keys(KEY_INVENTORY) as RegisteredPersistedKey[]).filter((key) => {
    const cls = KEY_INVENTORY[key]
    const sensitive = (PERSISTED_KEY_REGISTRY[key] as { sensitive?: boolean }).sensitive === true
    return cls.kind === 'dado' && sensitive && !cls.secret
  })
}
