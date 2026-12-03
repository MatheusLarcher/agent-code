/**
 * Backup do app (dois arquivos por backup: Conversas e Restante) — o que a tela
 * recebe do main e o que ela pede. O formato do arquivo em si fica em
 * `src/main/backup/manifest.ts`; aqui só o contrato do IPC.
 */

/** Os três grupos que o usuário marca ao restaurar. */
export type BackupGroupId = 'conversas' | 'memorias-cofre' | 'extras'

/** Os dois arquivos de cada backup. */
export type BackupArchiveId = 'conversas' | 'restante'

export const BACKUP_GROUP_IDS: readonly BackupGroupId[] = ['conversas', 'memorias-cofre', 'extras']

/** Rótulo e o aviso que acompanha cada grupo na tela de restauração. */
export const BACKUP_GROUP_TEXT: Record<BackupGroupId, { label: string; hint: string }> = {
  conversas: {
    label: 'Conversas',
    hint: 'Conversas, quadro de tarefas, planos e anexos.'
  },
  'memorias-cofre': {
    label: 'Memórias e cofre',
    hint: 'Também traz as configurações, as chaves de API e o login das contas que ainda não estão conectadas aqui.'
  },
  extras: {
    label: 'Skills, ferramentas e MCP',
    hint: 'Só o que você adicionou. O que precisar ser instalado de novo aparece numa lista depois.'
  }
}

/** Nome da pasta padrão, dentro de Documentos, enquanto o usuário não escolhe outra. */
export const BACKUP_DEFAULT_FOLDER = 'Agent Code Backups'

/** Regras da rotina (decididas com o usuário). */
export const BACKUP_DAILY_MS = 24 * 60 * 60 * 1000
export const BACKUP_IDLE_MS = 30 * 60 * 1000
export const BACKUP_MIN_GAP_MS = 3 * 60 * 60 * 1000
/** Quantos backups de cada arquivo ficam guardados, por computador. */
export const BACKUP_RETENTION = 7
/** Por quanto tempo a faixa de aviso fica adiada. */
export const BACKUP_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000
/** Último backup bom mais velho que isto: a faixa de falha não pode ser adiada. */
export const BACKUP_SNOOZE_LIMIT_MS = 3 * 24 * 60 * 60 * 1000

/** Um arquivo de backup numa pasta. */
export interface BackupFileDto {
  /** Caminho completo. */
  path: string
  name: string
  archive: BackupArchiveId
  /** Dia do backup (AAAA-MM-DD), tirado do nome. */
  date: string
  /** Computador que fez o backup, tirado do nome. */
  machine: string
  sizeBytes: number
  /** Protegido por senha (.zip.acenc). */
  encrypted: boolean
  modifiedAt: string
}

/** Os arquivos de um mesmo dia e computador (um ou dois). */
export interface BackupSetDto {
  id: string
  date: string
  machine: string
  /** Feito por este computador. */
  mine: boolean
  /** Feito antes de uma restauração (fica fora da contagem dos 7). */
  beforeRestore: boolean
  files: BackupFileDto[]
  totalBytes: number
}

export type BackupHealth = 'em-dia' | 'atrasado' | 'falhou' | 'nunca'

/** Por que a faixa do topo está aparecendo. */
export type BackupNoticeKind = 'sem-destino' | 'falhando' | 'destino-inacessivel'

export interface BackupNoticeDto {
  kind: BackupNoticeKind
  message: string
  /** Pode ser adiada por 7 dias. */
  snoozable: boolean
}

export interface BackupStatusDto {
  /** A pasta onde os backups estão sendo gravados agora. */
  destination: string
  /** Ainda é a pasta padrão em Documentos (não protege contra perda do disco). */
  usingDefault: boolean
  /** A pasta escolhida pelo usuário; null enquanto não escolheu. */
  chosen: string | null
  /** A pasta escolhida está inacessível e o backup caiu na pasta padrão. */
  fallback: boolean
  health: BackupHealth
  lastSuccessAt: string | null
  lastError: { at: string; message: string } | null
  /** Os dois arquivos do último backup bom (cada um só é regravado quando o conteúdo dele muda). */
  lastFiles: Partial<Record<BackupArchiveId, { name: string; sizeBytes: number; at: string }>>
  running: { startedAt: string; step: string } | null
  password: { set: boolean; canStore: boolean }
  /** A faixa do topo; null = nada a avisar (ou adiada). */
  notice: BackupNoticeDto | null
  /** O que ainda precisa ser instalado depois da última restauração. */
  pending: BackupPendingDto[]
}

export interface BackupListDto {
  dir: string
  sets: BackupSetDto[]
  totalBytes: number
}

/** O que faltou a restauração fazer sozinha. */
export interface BackupPendingDto {
  id: string
  kind: 'mcp' | 'plugin' | 'segredo' | 'login'
  name: string
  /** De onde vem (marketplace, comando, conta). */
  origin: string
  /** O comando ou a ação que resolve. */
  command: string
}

/** O que um arquivo escolhido tem dentro, antes de restaurar. */
export interface BackupInspectedFileDto {
  path: string
  name: string
  archive: BackupArchiveId | null
  encrypted: boolean
  /** Preenchidos quando o arquivo abriu. */
  createdAt: string | null
  machine: string | null
  appVersion: string | null
  groups: BackupGroupId[]
  sizeBytes: number
  /** Conversas, memórias, senhas do cofre e skills que o arquivo traz. */
  counts: { conversations?: number; memories?: number; secrets?: number; skills?: number; attachments?: number }
  /** Por que o arquivo não pode ser usado (corrompido, versão mais nova, senha errada). */
  error?: string
}

export interface BackupInspectionDto {
  files: BackupInspectedFileDto[]
  /** Há arquivo protegido e a senha ainda não foi informada (ou está errada). */
  needsPassword: boolean
  /** Os grupos que dá para restaurar com os arquivos que abriram. */
  groups: BackupGroupId[]
}

export interface BackupRestoreRequestDto {
  /** Um ou dois arquivos (conversas e restante) do mesmo backup. */
  files: string[]
  groups: BackupGroupId[]
  password?: string
}

export interface BackupRestoreResultDto {
  message: string
  /** Onde ficou o backup do estado de antes. */
  safetyFiles: string[]
  pending: BackupPendingDto[]
  /** O app vai reiniciar para abrir os dados restaurados. */
  relaunch: boolean
}

/** A primeira abertura: mostrar "Começar do zero" / "Tenho um backup"? */
export interface BackupWelcomeDto {
  show: boolean
}

/** Um resultado de operação que pode falhar com mensagem para a tela. */
export type BackupResult<T = void> = ({ ok: true } & (T extends void ? object : { value: T })) | { ok: false; error: string }
