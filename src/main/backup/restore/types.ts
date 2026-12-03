import type { BackupGroupId, BackupPendingDto } from '../../../shared/backup'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import type { PassphraseKey } from '../../memory/vaultPassphrase'
import type { BackupSources } from '../collect'

/**
 * O que a restauração usa do resto do app. Nada aqui importa o Electron: quem
 * liga (src/main/index.ts) passa as funções de verdade; os testes passam pastas
 * e bancos temporários.
 */

/** As fases com ponto de falha forçável (`failAt`, só nos testes). */
export type RestorePhase =
  | 'verificar'
  | 'seguranca'
  | 'extrair'
  | 'travar'
  | 'pastas'
  | 'chaves'
  | 'banco-auxiliar'
  | 'banco-copia'

/** O que a inspeção precisa: abrir (e decifrar) os arquivos escolhidos. */
export interface InspectDeps {
  /** Pasta no disco local onde os arquivos cifrados são abertos (apagados no fim). */
  workDir(): string
  /** A chave da senha do backup guardada neste PC; `null` = sem senha guardada. */
  backupKey(): PassphraseKey | null
}

export interface RestoreDeps extends InspectDeps {
  appVersion: string
  installationId(): string
  /** As pastas do app, `~/.claude` e `~/.claude.json` — as mesmas do gerador. */
  sources(): BackupSources
  /** Lança (com a mensagem para a tela) se alguma conversa estiver no meio de um turno. */
  assertIdle(): void
  /** Backup do estado atual (os arquivos `AgentCode-antes-da-restauracao-*`); devolve os caminhos. */
  createSafetyBackup(): Promise<string[]>
  /** Para a rotina de backup (um backup no meio da restauração copiaria meio estado). */
  cancelBackupRoutine(): Promise<void> | void
  /** Religa a rotina depois de uma restauração que falhou. */
  resumeBackupRoutine(): void
  /** O banco em uso é a nuvem? (restaurar lá mexeria nos dados dos outros computadores) */
  isCloud(): Promise<boolean>
  /** Drena a fila de gravação e retém as gravações até `release` ou o reinício. */
  drainAndHold(): Promise<void>
  /** Solta o que `drainAndHold` segurou (só numa falha: no sucesso o app reinicia). */
  release(): Promise<void> | void
  /** Fecha o banco em uso (pool, fila) para trocar as tabelas. */
  detach(): Promise<void>
  /** Reabre o banco em uso depois de uma falha. */
  reopen(): Promise<void>
  /** O PostgreSQL local; `null` = sem banco pronto. Continua valendo depois do `detach`. */
  database(): Promise<{ draft: PostgresConnectionDraft } | null>
  /** Pasta do pg_dump/pg_restore/psql embutidos. */
  binDir(): string
  /** O texto cru guardado numa chave de configuração; `null` = ausente. */
  readKey(key: string): Promise<string | null>
  /** Grava o texto cru de uma chave; `null` = apaga. */
  writeKey(key: string, raw: string | null): Promise<void>
  /** Cifra pelo selo do sistema (safeStorage): base64, ou `null` sem selo. */
  secrets: { encrypt(text: string): string | null }
  /** Guarda o que falta instalar (aparece na tela depois do reinício). */
  setPending(list: BackupPendingDto[]): Promise<void> | void
  /** Reinicia o app (chamado no fim de uma restauração bem-sucedida). */
  relaunch(): void
  afterRestore?(info: { groups: BackupGroupId[] }): Promise<void> | void
  /** O programa existe no PATH? Padrão: procura no PATH deste processo. */
  commandExists?(command: string): Promise<boolean>
  log(line: string): void
  /** Só nos testes: lança no fim da fase para provar a volta ao estado anterior. */
  failAt?(phase: RestorePhase): void
}

/** O que a recuperação na abertura usa. */
export type RecoverDeps = Pick<RestoreDeps, 'workDir' | 'sources' | 'writeKey' | 'log'> &
  Partial<Pick<RestoreDeps, 'database'>>

/** Falha esperada da restauração; a mensagem já é a frase da tela. */
export class RestoreError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'RestoreError'
  }
}
