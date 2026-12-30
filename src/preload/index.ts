import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { gitApi } from './gitApi'
import { gitNetworkApi } from './gitNetworkApi'
import { worktreeApi } from './worktreeApi'
import { githubApi } from './githubApi'
import { githubReposApi } from './githubReposApi'
import type { SuporteAjustes, SuporteAjustesPatch, SuporteMaquina, SuporteSessaoNaTela } from '../shared/suporteRemoto'
import type { SuporteResultadoAjustes, SuporteResultadoConectar, SuporteResultadoMaquina } from '../shared/suporteApi'
import { Channels } from '../shared/ipc'
import type { ClaudeLoginCodeResult, ClaudeLoginState } from '../shared/claudeLogin'
import { capacidadesDoSistema } from '../shared/platform'
import type { LinuxSistemaEstado, ResultadoAdminSemSenha } from '../shared/linuxSistema'
import type { ServicoEstado, ServicoResultado } from '../shared/servico'
import type { AppUpdateState, FeedbackDiagnostico } from '../shared/ipc'
import type { ProjectColorMap } from '../shared/projectColor'
import type {
  CloudInspectionDto,
  CloudSwitchAction,
  CloudSwitchRequestDto,
  DatabaseBackupListDto,
  DatabaseRestoreRequestDto,
  StorageTransitionResultDto
} from '../shared/databaseBackup'
import type { CloudSyncStatus } from '../shared/cloudSync'
import type {
  BackupInspectionDto,
  BackupListDto,
  BackupRestoreRequestDto,
  BackupRestoreResultDto,
  BackupResult,
  BackupStatusDto,
  BackupWelcomeDto
} from '../shared/backup'
import type { BackupPasswordResult, BackupPasswordStatus } from '../shared/backupPassword'
import { NOVOS_MODELOS_CHANNEL, type ModeloNovo } from '../shared/novosModelos'
import type { RemoteSearchResult } from '../shared/remoteSearch'
import type { PreviewFileResult } from '../shared/preview'
import type {
  AgentCodeApi,
  HandoffChangedMsg,
  HandoffCorrectEntregaRequest,
  HandoffCorrectEntregaResult,
  HandoffQueueDispatchedRequest,
  HandoffQueueDispatchedResult,
  HandoffQueueGateRequest,
  HandoffQueueGateResult,
  HandoffQueueListRequest,
  HandoffQueueListResult,
  HandoffListRequest,
  HandoffListResult,
  HandoffProjectActionRequest,
  HandoffProjectActionResult,
  HandoffProjectDirtyResult,
  HandoffProjectReorderRequest,
  PoAuthorizationListResult,
  HandoffQueueEditRequest,
  HandoffQueueEditResult,
  HandoffQueueReorderRequest,
  HandoffProjectReplyRequest,
  HandoffProjectReplyResult,
  HandoffProjectStatusResult,
  HandoffRegisterRequest,
  HandoffRegisterResult
} from '../shared/api'
import type { HandoffProjectSnapshot } from '../shared/handoffProject'
import type { HandoffQueueUndispatchApi, HandoffQueueUndispatchRequest, HandoffQueueUndispatchResult } from '../shared/handoffTracking'
import type { PoAuthorizationMap } from '../shared/poAuthorization'
import type { AvisoEspera } from '../shared/poEspera'
import type { HandoffNotice } from '../shared/handoffNotice'
import type { BoardPrintImageResult, BoardPrintsResult } from '../shared/boardPrints'
import type { PoChatMessage } from '../shared/poChat'
import type { AccountUsageResult, AddClaudeAccountResult, ClaudeAccountView, ReloginResult, UseAccountResult } from '../shared/claudeAccounts'
import type { TypeSafePauseStatus } from '../shared/typesafePause'
import type { ChromeBridgeStatus } from '../shared/chromeBridge'
import type { MockupCaptureResult, MockupRequest, MockupUrlResult } from '../shared/officeMockup'
import type { OfficeCallOpen, OfficeCallsState } from '../shared/officeCall'
import type { TarefaAcaoPedido, TarefaVista, Validado } from '../shared/tarefas'
import type { PlanningPeekDto } from '../shared/officeApi'
import type { MemoryListItem, MemoryReadResult } from '../shared/memoryPanel'
import type {
  ScrumActionResult,
  ScrumAskRequest,
  ScrumAskResult,
  ScrumChangedMsg,
  ScrumChatHistoryRequest,
  ScrumChatHistoryResult,
  ScrumDecideRequest,
  ScrumHistoryRequest,
  ScrumHistoryResult,
  ScrumPanelResult
} from '../shared/scrumPanel'
import type { CentralCorrection, CentralRouteRequest, CentralRouteResult, RemoteCentralChoose } from '../shared/central'
import type {
  ConversationQueryDto,
  ProjectConversationCountDto,
  AgentEventMsg,
  AgentInterruptResult,
  TurnEndWait,
  AgentMessageKind,
  SpeechSetupProgress,
  VoiceInstallStatus,
  VoiceComponent,
  VoiceSelfTest,
  AndroidToolchainStatus,
  VoiceEngine,
  WhisperStatus,
  AppConfig,
  BoardItem,
  BoardItemEvent,
  BoardItemStatus,
  ProjectBoard,
  CacheInfo,
  ClaudeAuthStatus,
  CodexStatus,
  ProvidersStatus,
  DeepSeekBalance,
  KimiConnectionResult,
  KimiUsage,
  SandboxCreateResult,
  FileAttachment,
  FileBytes,
  FileRefAttachment,
  FreezeRecord,
  ImageAttachment,
  MentionHit,
  ProjectDirListing,
  ProjectTree,
  ResolvedPastedRef,
  SkillInfo,
  SkillTierRow,
  PermissionExpiredMsg,
  PoProviderDiagnosticMsg,
  MemoristaProviderDiagnosticMsg,
  PermissionRequestMsg,
  PermissionResponse,
  PickedElement,
  PickElementResult,
  RemoteBuildProgressMsg,
  RemoteInboundMsg,
  McpCancelQueuedMsg,
  McpInboundMsg,
  FundoRetomarMsg,
  RemotePermissionResponseMsg,
  RemoteSetModelMsg,
  RemoteSetModeMsg,
  RemoteConversationAction,
  RemoteInfo,
  RemoteStatePayload,
  StartAgentOptions,
  PostgresConnectionDraft,
  PostgresPublicSettings,
  StorageStatusDto,
  VersionedConversationDto,
  ConversationChangeDto,
  ConversationSaveStatusDto,
  RepositoryChange,
  TaskBoard,
  TaskBoardDetail,
  TokenUsageHistory,
  TurnTimeTotals,
  OpenedPlanningDto,
  PlanningCardDto,
  PlanningChangedMsg,
  FlowPdfRequest,
  FlowPdfResult,
  PlanningMockupDto,
  PlanningOpenMockupResult,
  PlanningHandoffListDto,
  PlanningHandoffSentDto,
  PlanningHandoffSentMark,
  PlanningImportFile,
  PlanningLayoutDto,
  PlanningMediaContentDto,
  PlanningRef,
  PlanningResult,
  PlanningRoteiroDto,
  PlanMediaDto,
  SuggestTitleResult
} from '../shared/ipc'

import type { ContextTurnSummary, ContextTurnDetail, ContextExactCount, ContextTurnChanged } from '../shared/contextSnapshot'
import { BULK_READ_DEADLINE_MS, NETWORK_READ_DEADLINE_MS, READ_DEADLINE_MS, readDeadlineMessage } from '../shared/readDeadline'

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/**
 * Leitura de banco que a tela espera: com prazo (shared/readDeadline.ts). Estourou,
 * rejeita com a marca que a tela reconhece e ela mostra "tentar de novo"; a
 * consulta no main segue, só a espera acaba.
 */
function invokeRead<T>(deadlineMs: number, channel: string, ...args: unknown[]): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(readDeadlineMessage(deadlineMs))), deadlineMs)
  })
  return Promise.race([ipcRenderer.invoke(channel, ...args) as Promise<T>, expired]).finally(() => clearTimeout(timer))
}

const read = <T>(channel: string, ...args: unknown[]): Promise<T> => invokeRead<T>(READ_DEADLINE_MS, channel, ...args)

// `HandoffQueueUndispatchApi` (shared/handoffTracking.ts) fica fora de AgentCodeApi de
// propósito: o contrato mora junto da fila do quadro, e a tela o lê como opcional.
const api: AgentCodeApi & HandoffQueueUndispatchApi = {
  ...gitApi,
  ...gitNetworkApi,
  ...worktreeApi,
  ...githubApi,
  ...githubReposApi,
  // Mesma conta do main (shared/platform.ts): a tela sabe o sistema sem ida e volta.
  plataforma: capacidadesDoSistema(process.platform, process.env.XDG_CURRENT_DESKTOP),
  getAppVersion: (): Promise<string> => ipcRenderer.invoke(Channels.appGetVersion),
  novosModelos: (): Promise<ModeloNovo[]> => ipcRenderer.invoke(NOVOS_MODELOS_CHANNEL),
  getAppName: (): Promise<string> => ipcRenderer.invoke(Channels.appGetName),
  // Atualização automática (main/appUpdate/): estado, mudanças e as ações do indicador.
  getUpdateState: (): Promise<AppUpdateState> => ipcRenderer.invoke(Channels.updateStateGet),
  onUpdateStateChanged: (cb: (state: AppUpdateState) => void): (() => void) => on(Channels.updateStateChanged, cb),
  updateCheckNow: (): Promise<AppUpdateState> => ipcRenderer.invoke(Channels.updateCheckNow),
  updateInstallNow: (opts?: { force?: boolean }): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke(Channels.updateInstallNow, { force: opts?.force === true }),
  updateScheduleWhenIdle: (): Promise<AppUpdateState> => ipcRenderer.invoke(Channels.updateScheduleWhenIdle),
  updateCancelSchedule: (): Promise<AppUpdateState> => ipcRenderer.invoke(Channels.updateCancelSchedule),
  // Detector de travadas: ninguém espera a resposta; quem valida é o main (freezeLog.ts).
  logFreezes: (batch: FreezeRecord[]): void => {
    void ipcRenderer.invoke(Channels.perfLogFreezes, batch).catch(() => undefined)
  },
  // app config (Settings screen)
  getConfig: (): Promise<AppConfig> => ipcRenderer.invoke(Channels.configGet),
  setConfig: (patch: Partial<AppConfig>): Promise<void> => ipcRenderer.invoke(Channels.configSet, patch),
  isTypeSafeConfigured: (): Promise<boolean> => ipcRenderer.invoke(Channels.typesafeIsConfigured),
  onAppCloseRequested: (cb: () => void): (() => void) => on(Channels.appCloseRequested, cb),
  appCloseReady: (): Promise<void> => ipcRenderer.invoke(Channels.appCloseReady),
  onAppReloadRequested: (cb: () => void): (() => void) => on(Channels.appReloadRequested, cb),
  appReloadReady: (): Promise<void> => ipcRenderer.invoke(Channels.appReloadReady),
  getStorageStatus: (): Promise<StorageStatusDto> => ipcRenderer.invoke(Channels.storageStatusGet),
  getPostgresSettings: (): Promise<PostgresPublicSettings> =>
    ipcRenderer.invoke(Channels.storagePostgresSettingsGet),
  testPostgresConnection: (draft: PostgresConnectionDraft): Promise<void> =>
    ipcRenderer.invoke(Channels.storagePostgresTest, draft),
  savePostgresConnection: (draft: PostgresConnectionDraft): Promise<void> =>
    ipcRenderer.invoke(Channels.storagePostgresSave, draft),
  getMonitorMemorias: (convId?: string) => ipcRenderer.invoke(Channels.monitorMemoriasHistorico, convId),
  onMonitorMemorias: (cb) => on(Channels.monitorMemoriasEvento, cb),
  onSkillado: (cb) => on(Channels.skilladoEvento, cb),
  fixarSkill: (convId: string, nome: string): Promise<boolean> => ipcRenderer.invoke(Channels.skilladoFixar, convId, nome),
  skilladoUltimo: (convId: string) => ipcRenderer.invoke(Channels.skilladoUltimo, convId),
  registrarRotulo: (r: { tipo: 'rotulo.memoria-aberta'; memoria: string; convId?: string }) => ipcRenderer.send(Channels.decisoesRotulo, r),
  abrirRegistroMonitor: () => ipcRenderer.invoke(Channels.monitorMemoriasAbrirRegistro),
  getGrafoMonitor: () => ipcRenderer.invoke(Channels.monitorMemoriasGrafo),
  getResumoMonitor: () => ipcRenderer.invoke(Channels.monitorMemoriasResumo),
  abrirMonitorNoNavegador: () => ipcRenderer.invoke(Channels.monitorMemoriasNavegador),
  activatePostgres: (draft: PostgresConnectionDraft): Promise<boolean> =>
    ipcRenderer.invoke(Channels.storagePostgresActivate, draft),
  deactivatePostgres: (): Promise<boolean> => ipcRenderer.invoke(Channels.storagePostgresDeactivate),
  retryStorage: (draft?: PostgresConnectionDraft): Promise<void> => ipcRenderer.invoke(Channels.storageRetry, draft),
  clearPostgresPassword: (): Promise<void> => ipcRenderer.invoke(Channels.storagePostgresPasswordClear),
  listDatabaseBackups: (): Promise<DatabaseBackupListDto> => read(Channels.storageBackupsList),
  deleteDatabaseBackup: (file: string): Promise<void> => ipcRenderer.invoke(Channels.storageBackupDelete, file),
  restoreDatabaseBackup: (request: DatabaseRestoreRequestDto): Promise<{ relaunch: boolean; message: string }> =>
    ipcRenderer.invoke(Channels.storageBackupRestore, request),
  onDatabaseBackupsChanged: (cb: () => void): (() => void) => on(Channels.storageBackupsChanged, () => cb()),
  inspectCloudDatabase: (action: CloudSwitchAction, draft?: PostgresConnectionDraft): Promise<CloudInspectionDto> =>
    ipcRenderer.invoke(Channels.storageCloudInspect, action, draft),
  switchCloudDatabase: (request: CloudSwitchRequestDto): Promise<{ message: string }> =>
    ipcRenderer.invoke(Channels.storageCloudSwitch, request),
  onStorageTransitionResult: (cb: (result: StorageTransitionResultDto) => void): (() => void) =>
    on(Channels.storageTransitionResult, cb),
  onStorageStatusChanged: (cb: (status: StorageStatusDto) => void): (() => void) =>
    on(Channels.storageStatusChanged, cb),
  /** id → nome do outro PC ('' = desconhecido; null = nasceu neste). null = nuvem desligada. */
  conversationOrigins: (ids: string[]): Promise<Record<string, string | null> | null> =>
    ipcRenderer.invoke(Channels.conversationOrigins, ids),
  getCloudSync: (): Promise<CloudSyncStatus> => ipcRenderer.invoke(Channels.storageCloudSyncGet),
  setCloudSync: (on: boolean): Promise<CloudSyncStatus> => ipcRenderer.invoke(Channels.storageCloudSyncSet, on),
  syncCloudNow: (): Promise<CloudSyncStatus> => ipcRenderer.invoke(Channels.storageCloudSyncNow),
  onCloudSyncChanged: (cb: (status: CloudSyncStatus) => void): (() => void) => on(Channels.storageCloudSyncChanged, cb),
  onStorageFlushRequested: (cb: (requestId: string) => void): (() => void) =>
    on(Channels.storageFlushRequested, cb),
  storageFlushReady: (requestId: string, error?: string): Promise<void> =>
    ipcRenderer.invoke(Channels.storageFlushReady, requestId, error),
  onStorageChanged: (cb: (changes: RepositoryChange[]) => void): (() => void) => on(Channels.storageChanged, cb),
  loadVersionedConversations: (query?: ConversationQueryDto, options?: { deadlineMs?: number }): Promise<VersionedConversationDto[]> =>
    invokeRead(options?.deadlineMs ?? READ_DEADLINE_MS, Channels.conversationsLoadVersioned, query),
  countConversationsByProject: (): Promise<ProjectConversationCountDto[]> =>
    invokeRead(BULK_READ_DEADLINE_MS, Channels.conversationsCountByProject),
  // Fila de gravação: `send`, sem resposta — a tela nunca espera o banco.
  syncConversations: (changes: ConversationChangeDto[]): void => ipcRenderer.send(Channels.conversationsSync, changes),
  flushConversations: (ids?: string[], deadlineMs?: number): Promise<boolean> =>
    ipcRenderer.invoke(Channels.conversationsFlush, ids, deadlineMs),
  getConversationSaveStatus: (): Promise<ConversationSaveStatusDto> => ipcRenderer.invoke(Channels.conversationsSaveStatus),
  onConversationSaveStatus: (cb: (status: ConversationSaveStatusDto) => void): (() => void) =>
    on(Channels.conversationsSaveStatus, cb),
  onConversationResync: (cb: (id: string) => void): (() => void) => on(Channels.conversationsResync, cb),
  onCentralRemote: (cb: (record: VersionedConversationDto) => void): (() => void) =>
    on(Channels.conversationsCentralRemote, cb),
  setWindowsControlEnabled: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke(Channels.windowsControlSetEnabled, enabled),
  onWindowsControlChanged: (cb: (enabled: boolean) => void): (() => void) =>
    on(Channels.windowsControlChanged, cb),
  setChromeControlEnabled: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke(Channels.chromeControlSetEnabled, enabled),
  onChromeControlChanged: (cb: (enabled: boolean) => void): (() => void) => on(Channels.chromeControlChanged, cb),
  // Suporte remoto a clientes (suporteRemoto/canais.ts).
  getSuporteAjustes: (): Promise<SuporteAjustes> => ipcRenderer.invoke(Channels.suporteAjustes),
  salvarSuporteAjustes: (patch: SuporteAjustesPatch): Promise<SuporteResultadoAjustes> =>
    ipcRenderer.invoke(Channels.suporteSalvarAjustes, patch),
  onSuporteAjustesMudou: (cb: (ajustes: SuporteAjustes) => void): (() => void) => on(Channels.suporteAjustesMudou, cb),
  getSuporteStatus: (): Promise<SuporteSessaoNaTela[]> => ipcRenderer.invoke(Channels.suporteStatus),
  onSuporteStatusMudou: (cb: (sessoes: SuporteSessaoNaTela[]) => void): (() => void) => on(Channels.suporteStatusMudou, cb),
  conectarSuporte: (convId: string, codigo: string): Promise<SuporteResultadoConectar> =>
    ipcRenderer.invoke(Channels.suporteConectar, convId, codigo),
  desconectarSuporte: (id: string, convId?: string): Promise<boolean> => ipcRenderer.invoke(Channels.suporteDesconectar, id, convId),
  getSuporteHistorico: (): Promise<SuporteMaquina[]> => ipcRenderer.invoke(Channels.suporteHistorico),
  onSuporteHistoricoMudou: (cb: (maquinas: SuporteMaquina[]) => void): (() => void) => on(Channels.suporteHistoricoMudou, cb),
  renomearMaquinaSuporte: (codigo: string, apelido: string): Promise<SuporteResultadoMaquina> =>
    ipcRenderer.invoke(Channels.suporteRenomear, codigo, apelido),
  removerMaquinaSuporte: (codigo: string): Promise<SuporteResultadoMaquina> => ipcRenderer.invoke(Channels.suporteRemover, codigo),
  presencaSuporte: (): Promise<string[]> => ipcRenderer.invoke(Channels.suportePresenca),
  getChromeBridgeStatus: (): Promise<ChromeBridgeStatus> => ipcRenderer.invoke(Channels.chromeBridgeStatus),
  // Linux: acesso de administrador sem senha e chaveiro (main/adminRun/canaisLinux.ts).
  getLinuxSistema: (renovar?: boolean): Promise<LinuxSistemaEstado> => ipcRenderer.invoke(Channels.linuxSistemaEstado, renovar === true),
  definirAdminSemSenha: (ligar: boolean): Promise<ResultadoAdminSemSenha> => ipcRenderer.invoke(Channels.linuxAdminSemSenhaDefinir, ligar),
  onLinuxSistemaMudou: (cb: (estado: LinuxSistemaEstado) => void): (() => void) => on(Channels.linuxSistemaMudou, cb),
  // Modo serviço (main/servico/canais.ts). A senha vai direto ao main, sem passar por log.
  getServico: (renovar?: boolean): Promise<ServicoEstado> => ipcRenderer.invoke(Channels.servicoEstado, renovar === true),
  ligarServico: (senha: string): Promise<ServicoResultado> => ipcRenderer.invoke(Channels.servicoLigar, senha),
  desligarServico: (): Promise<ServicoResultado> => ipcRenderer.invoke(Channels.servicoDesligar),
  sairDoApp: (desligar: boolean): Promise<ServicoResultado | null> => ipcRenderer.invoke(Channels.servicoSair, desligar === true),
  onServicoMudou: (cb: (estado: ServicoEstado) => void): (() => void) => on(Channels.servicoMudou, cb),
  onServicoSairPedido: (cb: () => void): (() => void) => on(Channels.servicoSairPedido, cb),
  onChromeBridgeStatusChanged: (cb: (status: ChromeBridgeStatus) => void): (() => void) =>
    on(Channels.chromeBridgeStatusChanged, cb),
  installChromeExtension: (open?: boolean): Promise<string> => ipcRenderer.invoke(Channels.chromeExtensionInstall, open),

  // directory picker
  pathExists: (path: string): Promise<boolean> => ipcRenderer.invoke(Channels.pathExists, path),
  folderContents: (path: string) => ipcRenderer.invoke(Channels.folderContents, path),
  findProjectFolders: (projects: Array<{ id: string; remoteGit?: string; pastaGravada?: string }>): Promise<Record<string, string>> =>
    ipcRenderer.invoke(Channels.findProjectFolders, projects),
  pickDirectory: (uso?: 'projeto'): Promise<string | null> => ipcRenderer.invoke(Channels.pickDirectory, uso),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke(Channels.pickFile),
  openInEditor: (dir: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke(Channels.openInEditor, dir),
  openInFolder: (dir: string): Promise<{ ok: boolean; message: string }> =>
    ipcRenderer.invoke(Channels.openInFolder, dir),
  revealFile: (req: Parameters<AgentCodeApi['revealFile']>[0]): ReturnType<AgentCodeApi['revealFile']> =>
    ipcRenderer.invoke(Channels.revealFile, req),
  mentionSearch: (root: string, query: string): Promise<MentionHit[]> =>
    ipcRenderer.invoke(Channels.mentionSearch, root, query),
  listSkills: (root: string): Promise<SkillInfo[]> =>
    ipcRenderer.invoke(Channels.listSkills, root),
  skillTierList: (): Promise<SkillTierRow[]> => ipcRenderer.invoke(Channels.skillTierList),
  skillRepetidasProcurar: () => ipcRenderer.invoke(Channels.skillRepetidasProcurar),
  skillJuncaoPrevia: (nomes: string[], manter: string) => ipcRenderer.invoke(Channels.skillJuncaoPrevia, nomes, manter),
  skillJuncaoAplicar: (nomes: string[], manter: string, texto: string) => ipcRenderer.invoke(Channels.skillJuncaoAplicar, nomes, manter, texto),
  projectTree: (root: string, keep: string[] = []): Promise<ProjectTree> =>
    ipcRenderer.invoke(Channels.projectTree, root, keep),
  projectDir: (root: string, rel: string): Promise<ProjectDirListing> =>
    ipcRenderer.invoke(Channels.projectDir, root, rel),
  projectIcon: (root: string): Promise<string | null> =>
    ipcRenderer.invoke(Channels.projectIcon, root),
  projectIconMenu: (root: string): Promise<{ icon: string | null } | { trocarPasta: true } | null> =>
    ipcRenderer.invoke(Channels.projectIconMenu, root),
  bibliotecarioAgora: (): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke(Channels.bibliotecarioAgora),
  projectColors: (cwds: string[]): Promise<ProjectColorMap> =>
    read(Channels.projectColors, cwds),
  downloadFile: (path: string): Promise<{ ok: boolean; message: string; saved?: string }> =>
    ipcRenderer.invoke(Channels.fileDownload, path),
  readFile: (path: string): Promise<string> => ipcRenderer.invoke(Channels.fileRead, path),
  readFileBytes: (path: string): Promise<FileBytes> => ipcRenderer.invoke(Channels.fileReadBytes, path),
  // Aba Preview: texto/planilha convertidos no main, ou a URL agent-preview:// (html/mídia).
  previewReadFile: (path: string): Promise<PreviewFileResult> => ipcRenderer.invoke(Channels.previewReadFile, path),
  resolvePastedPath: (path: string): Promise<ResolvedPastedRef> =>
    ipcRenderer.invoke(Channels.resolvePastedPath, path),
  downloadPastedUrl: (url: string, convId: string): Promise<ResolvedPastedRef> =>
    ipcRenderer.invoke(Channels.downloadPastedUrl, url, convId),
  stashDraftAttachment: (
    convId: string,
    file: { name: string; mediaType: string; data: string }
  ): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke(Channels.stashDraftAttachment, convId, file),
  discardDraftAttachments: (convId: string, paths: string[]): Promise<number> =>
    ipcRenderer.invoke(Channels.discardDraftAttachments, convId, paths),
  promoteDraftAttachments: (convId: string, paths: string[]): Promise<string[]> =>
    ipcRenderer.invoke(Channels.promoteDraftAttachments, convId, paths),
  // Synchronous — webUtils runs directly in the preload process, no IPC round
  // trip. Returns '' if the File wasn't constructed from a real path on disk
  // (e.g. a blob built in JS, or a screenshot never saved anywhere).
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
  getCacheInfo: (): Promise<CacheInfo> => ipcRenderer.invoke(Channels.cacheGetInfo),
  pastaMemorias: (
    acao: 'escolher' | 'padrao' | 'procurar' | 'usar',
    alvo?: string
  ): Promise<{ ok: boolean; message: string; pasta?: string; memorias?: number }> =>
    ipcRenderer.invoke(Channels.pastaMemorias, acao, alvo),
  listSecrets: () => ipcRenderer.invoke(Channels.secretVaultList),
  deleteSecret: (name: string) => ipcRenderer.invoke(Channels.secretVaultDelete, name),
  vaultPassphraseStatus: () => ipcRenderer.invoke(Channels.secretVaultPassphraseStatus),
  setVaultPassphrase: (passphrase: string) => ipcRenderer.invoke(Channels.secretVaultSetPassphrase, passphrase),
  // Backup do app (dois arquivos por backup): estado, rotina, destino e restauração.
  backupStatus: (): Promise<BackupStatusDto> => ipcRenderer.invoke(Channels.backupStatus),
  onBackupChanged: (cb: (status: BackupStatusDto) => void): (() => void) => on(Channels.backupChanged, cb),
  backupRunNow: (): Promise<BackupResult> => ipcRenderer.invoke(Channels.backupRunNow),
  backupChooseDestination: (): Promise<BackupResult<string> | null> => ipcRenderer.invoke(Channels.backupChooseDestination),
  backupSnooze: (): Promise<BackupStatusDto> => ipcRenderer.invoke(Channels.backupSnooze),
  backupList: (): Promise<BackupListDto> => ipcRenderer.invoke(Channels.backupList),
  backupDelete: (setId: string): Promise<BackupResult> => ipcRenderer.invoke(Channels.backupDelete, setId),
  backupPickFiles: (kind: 'arquivo' | 'pasta'): Promise<string[] | null> => ipcRenderer.invoke(Channels.backupPickFiles, kind),
  backupInspect: (files: string[], password?: string): Promise<BackupInspectionDto> =>
    ipcRenderer.invoke(Channels.backupInspect, files, password),
  backupRestore: (request: BackupRestoreRequestDto): Promise<BackupResult<BackupRestoreResultDto>> =>
    ipcRenderer.invoke(Channels.backupRestore, request),
  backupWelcome: (): Promise<BackupWelcomeDto> => ipcRenderer.invoke(Channels.backupWelcome),
  backupWelcomeDone: (): Promise<void> => ipcRenderer.invoke(Channels.backupWelcomeDone),
  backupPendingDismiss: (id: string): Promise<BackupStatusDto> => ipcRenderer.invoke(Channels.backupPendingDismiss, id),
  backupPasswordStatus: (): Promise<BackupPasswordStatus> => ipcRenderer.invoke(Channels.backupPasswordStatus),
  backupPasswordSet: (password: string): Promise<BackupPasswordResult> => ipcRenderer.invoke(Channels.backupPasswordSet, password),
  backupPasswordChange: (current: string, next: string): Promise<BackupPasswordResult> =>
    ipcRenderer.invoke(Channels.backupPasswordChange, { current, next }),
  backupPasswordRemove: (current: string): Promise<BackupPasswordResult> => ipcRenderer.invoke(Channels.backupPasswordRemove, current),
  importarPrincipalListar: () => ipcRenderer.invoke(Channels.importarPrincipalListar),
  importarPrincipalImportar: (ids: string[]) => ipcRenderer.invoke(Channels.importarPrincipalImportar, ids),
  importarAutoStatus: () => ipcRenderer.invoke(Channels.importarAutoStatus),
  importarAutoSet: (ligado: boolean) => ipcRenderer.invoke(Channels.importarAutoSet, ligado),
  listMemoryConflicts: () => read(Channels.memoryConflicts),
  discardMemoryProposal: (id: string) => ipcRenderer.invoke(Channels.memoryDiscardProposal, id),
  tasksBoard: (
    query?: { projectCwd?: string; conversationId?: string; includeFinished?: boolean }
  ): Promise<TaskBoard> => read(Channels.tasksBoard, query),
  tasksDetail: (taskId: string): Promise<TaskBoardDetail | null> =>
    read(Channels.tasksDetail, taskId),
  boardList: (query: {
    projectCwd: string
    conversationId?: string
    includeDismissed?: boolean
  }): Promise<ProjectBoard> => read(Channels.boardList, query),
  boardDismiss: (id: string, dismissed: boolean): Promise<BoardItem | null> =>
    ipcRenderer.invoke(Channels.boardDismiss, id, dismissed),
  boardMove: (id: string, toStatus: BoardItemStatus): Promise<{ ok: boolean; message?: string }> =>
    ipcRenderer.invoke(Channels.boardMove, id, toStatus),
  boardItemEvents: (boardItemId: string): Promise<BoardItemEvent[]> =>
    read(Channels.boardItemEvents, boardItemId),
  boardPrints: (query: { projectCwd?: string; boardItemId?: string }): Promise<BoardPrintsResult> =>
    read(Channels.boardPrints, query),
  boardPrintImage: (id: string): Promise<BoardPrintImageResult> => read(Channels.boardPrintImage, id),
  poChatHistory: (req: { projectCwd: string }): Promise<{ ok: true; messages: PoChatMessage[] } | { ok: false; message: string }> =>
    ipcRenderer.invoke(Channels.poChatHistory, req),
  poChatAsk: (req: { projectCwd: string; question: string }): Promise<{ ok: true; messages: PoChatMessage[] } | { ok: false; message: string }> =>
    ipcRenderer.invoke(Channels.poChatAsk, req),
  poChatVerify: (req: { projectCwd: string; messageId: string }): Promise<{ ok: true; messages: PoChatMessage[] } | { ok: false; message: string }> =>
    ipcRenderer.invoke(Channels.poChatVerify, req),
  poChatCancel: (req: { projectCwd: string }): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.poChatCancel, req),
  poChatApply: (req: { projectCwd: string; messageId: string; index: number }): Promise<{ ok: true; messages: PoChatMessage[] } | { ok: false; message: string }> =>
    ipcRenderer.invoke(Channels.poChatApply, req),
  poChatSend: (req: {
    projectCwd: string
    messageId: string
    index: number
    conversationId?: string
    conversationTitle?: string
  }): Promise<{ ok: true; messages: PoChatMessage[] } | { ok: false; message: string }> => ipcRenderer.invoke(Channels.poChatSend, req),
  scrumPanel: (): Promise<ScrumPanelResult> => ipcRenderer.invoke(Channels.scrumPanel),
  scrumHistory: (req: ScrumHistoryRequest): Promise<ScrumHistoryResult> => ipcRenderer.invoke(Channels.scrumHistory, req),
  scrumChatHistory: (req?: ScrumChatHistoryRequest): Promise<ScrumChatHistoryResult> => ipcRenderer.invoke(Channels.scrumChatHistory, req ?? {}),
  scrumAsk: (req: ScrumAskRequest): Promise<ScrumAskResult> => ipcRenderer.invoke(Channels.scrumAsk, req),
  scrumDecideDeclaration: (req: ScrumDecideRequest): Promise<ScrumActionResult> => ipcRenderer.invoke(Channels.scrumDecideDeclaration, req),
  onScrumChanged: (cb: (m: ScrumChangedMsg) => void): (() => void) => on(Channels.scrumChanged, cb),
  onBoardChanged: (cb: (m: { projectId: string }) => void): (() => void) => on(Channels.boardChanged, cb),
  planningList: (req: { projectCwd: string }): Promise<PlanningResult<{ slugs: string[] }>> =>
    ipcRenderer.invoke(Channels.planningList, req),
  planningCreate: (req: PlanningRef & { titulo: string }): Promise<PlanningResult<{ plan: OpenedPlanningDto }>> =>
    ipcRenderer.invoke(Channels.planningCreate, req),
  planningOpen: (req: PlanningRef): Promise<PlanningResult<{ plan: OpenedPlanningDto }>> =>
    ipcRenderer.invoke(Channels.planningOpen, req),
  planningClose: (req: PlanningRef): Promise<PlanningResult> => ipcRenderer.invoke(Channels.planningClose, req),
  planningSaveCard: (
    req: PlanningRef & { card: PlanningCardDto; expectedRev: number }
  ): Promise<PlanningResult<{ card: PlanningCardDto }>> => ipcRenderer.invoke(Channels.planningSaveCard, req),
  planningDeleteCard: (req: PlanningRef & { id: string; expectedRev: number }): Promise<PlanningResult> =>
    ipcRenderer.invoke(Channels.planningDeleteCard, req),
  planningSaveRoteiro: (
    req: PlanningRef & { roteiro: Omit<PlanningRoteiroDto, 'rev'>; expectedRev: number }
  ): Promise<PlanningResult<{ roteiro: PlanningRoteiroDto }>> => ipcRenderer.invoke(Channels.planningSaveRoteiro, req),
  planningSaveLayout: (req: PlanningRef & { layout: PlanningLayoutDto }): Promise<PlanningResult> =>
    ipcRenderer.invoke(Channels.planningSaveLayout, req),
  planningPeek: (req: PlanningRef): Promise<PlanningResult<{ plan: PlanningPeekDto }>> => ipcRenderer.invoke(Channels.planningPeek, req),
  memoryListEntries: (): Promise<MemoryListItem[]> => read(Channels.memoryListEntries),
  memoryReadEntry: (relPath: string): Promise<MemoryReadResult | null> => read(Channels.memoryReadEntry, relPath),
  planningListHandoffs: (req: PlanningRef): Promise<PlanningResult<PlanningHandoffListDto>> =>
    ipcRenderer.invoke(Channels.planningListHandoffs, req),
  planningWriteHandoff: (
    req: PlanningRef & { conteudo: string; etapas?: string[] }
  ): Promise<PlanningResult<{ name: string }>> => ipcRenderer.invoke(Channels.planningWriteHandoff, req),
  handoffRegister: (req: HandoffRegisterRequest): Promise<HandoffRegisterResult> =>
    ipcRenderer.invoke(Channels.handoffRegister, req),
  handoffList: (req?: HandoffListRequest): Promise<HandoffListResult> => read(Channels.handoffList, req ?? {}),
  handoffCorrectEntrega: (req: HandoffCorrectEntregaRequest): Promise<HandoffCorrectEntregaResult> =>
    ipcRenderer.invoke(Channels.handoffCorrectEntrega, req),
  handoffQueueGate: (req: HandoffQueueGateRequest): Promise<HandoffQueueGateResult> => ipcRenderer.invoke(Channels.handoffQueueGate, req),
  handoffQueueDispatched: (req: HandoffQueueDispatchedRequest): Promise<HandoffQueueDispatchedResult> =>
    ipcRenderer.invoke(Channels.handoffQueueDispatched, req),
  handoffQueueUndispatch: (req: HandoffQueueUndispatchRequest): Promise<HandoffQueueUndispatchResult> =>
    ipcRenderer.invoke(Channels.handoffQueueUndispatch, req),
  handoffQueueList: (req?: HandoffQueueListRequest): Promise<HandoffQueueListResult> =>
    read(Channels.handoffQueueList, req ?? {}),
  handoffProjectStatus: (): Promise<HandoffProjectStatusResult> => read(Channels.handoffProjectStatus, {}),
  handoffProjectAction: (req: HandoffProjectActionRequest): Promise<HandoffProjectActionResult> =>
    ipcRenderer.invoke(Channels.handoffProjectAction, req),
  handoffProjectReply: (req: HandoffProjectReplyRequest): Promise<HandoffProjectReplyResult> =>
    ipcRenderer.invoke(Channels.handoffProjectReply, req),
  onHandoffProjectChanged: (cb: (snapshot: HandoffProjectSnapshot) => void): (() => void) => on(Channels.handoffProjectChanged, cb),
  handoffQueueEdit: (req: HandoffQueueEditRequest): Promise<HandoffQueueEditResult> => ipcRenderer.invoke(Channels.handoffQueueEdit, req),
  handoffQueueReorder: (req: HandoffQueueReorderRequest): Promise<HandoffQueueEditResult> =>
    ipcRenderer.invoke(Channels.handoffQueueReorder, req),
  handoffProjectReorder: (req: HandoffProjectReorderRequest): Promise<HandoffQueueEditResult> =>
    ipcRenderer.invoke(Channels.handoffProjectReorder, req),
  handoffProjectDirty: (req: { conversationId: string }): Promise<HandoffProjectDirtyResult> =>
    ipcRenderer.invoke(Channels.handoffProjectDirty, req),
  poAuthorizationList: (): Promise<PoAuthorizationListResult> => read(Channels.poAuthorizationList),
  poAuthorizationRevoke: (req: { conversationId: string }): Promise<{ ok: true } | { ok: false; message: string }> =>
    ipcRenderer.invoke(Channels.poAuthorizationRevoke, req),
  onPoAuthorizationsChanged: (cb: (map: PoAuthorizationMap) => void): (() => void) => on(Channels.poAuthorizationsChanged, cb),
  onPoAvisoEspera: (cb: (aviso: AvisoEspera) => void): (() => void) => on(Channels.poAvisoEspera, cb),
  onHandoffChanged: (cb: (m: HandoffChangedMsg) => void): (() => void) => on(Channels.handoffChanged, cb),
  onHandoffNotice: (cb: (n: HandoffNotice) => void): (() => void) => on(Channels.handoffNotice, cb),
  planningMarkHandoffsSent: (
    req: PlanningRef & { entries: PlanningHandoffSentMark[] }
  ): Promise<PlanningResult<{ sent: PlanningHandoffSentDto[] }>> =>
    ipcRenderer.invoke(Channels.planningMarkHandoffsSent, req),
  planningDiscardHandoffs: (req: PlanningRef & { names?: string[] }): Promise<PlanningResult<{ discarded: string[] }>> =>
    ipcRenderer.invoke(Channels.planningDiscardHandoffs, req),
  planningImportMedia: (
    req: PlanningRef & { files: PlanningImportFile[] }
  ): Promise<PlanningResult<{ media: PlanMediaDto[] }>> => ipcRenderer.invoke(Channels.planningImportMedia, req),
  planningReadMedia: (req: PlanningRef & { name: string }): Promise<PlanningResult<PlanningMediaContentDto>> =>
    ipcRenderer.invoke(Channels.planningReadMedia, req),
  planningExportPdf: (req: FlowPdfRequest): Promise<FlowPdfResult> => ipcRenderer.invoke(Channels.planningExportPdf, req),
  planningCopyPlans: (req: { projectCwd: string; from: string; slugs: string[] }): Promise<PlanningResult<{ jaExistiam: string[] }>> =>
    ipcRenderer.invoke(Channels.planningCopyPlans, req),
  planningListMockups: (req: PlanningRef): Promise<PlanningMockupDto[]> => ipcRenderer.invoke(Channels.planningListMockups, req),
  planningOpenMockup: (req: PlanningRef & { path: string }): Promise<PlanningOpenMockupResult> =>
    ipcRenderer.invoke(Channels.planningOpenMockup, req),
  onPlanningChanged: (cb: (m: PlanningChangedMsg) => void): (() => void) => on(Channels.planningChanged, cb),
  kvGet: (key: string): Promise<string | null> => ipcRenderer.invoke(Channels.kvGet, key),
  kvSet: (key: string, value: string): Promise<void> => ipcRenderer.invoke(Channels.kvSet, key, value),
  loadAllConversations: (): Promise<unknown[]> => ipcRenderer.invoke(Channels.conversationsLoadAll),
  suggestConversationTitle: (req: { text: string; convId?: string }): Promise<SuggestTitleResult> =>
    ipcRenderer.invoke(Channels.conversationSuggestTitle, req),

  // Voice (chat) — local engines in main
  transcribeAudio: (
    audioBase64: string,
    mimeType: string
  ): Promise<{ ok: boolean; text?: string; error?: string }> =>
    ipcRenderer.invoke(Channels.voiceTranscribe, audioBase64, mimeType),
  speak: (
    text: string,
    opts?: { voice?: string; speed?: number; engine?: VoiceEngine; openaiVoice?: string }
  ): Promise<{ ok: boolean; audioBase64?: string; mimeType?: string; error?: string; fallback?: string }> =>
    ipcRenderer.invoke(Channels.voiceTts, text, opts),
  voiceStatus: (): Promise<WhisperStatus> => ipcRenderer.invoke(Channels.voiceStatus),
  voiceInstall: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(Channels.voiceInstall),
  voiceInstallStatus: (): Promise<VoiceInstallStatus> => ipcRenderer.invoke(Channels.voiceInstallStatus),
  voiceComponentStatus: (c: VoiceComponent): Promise<VoiceInstallStatus> =>
    ipcRenderer.invoke(Channels.voiceComponentStatus, c),
  voiceComponentInstall: (c: VoiceComponent): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(Channels.voiceComponentInstall, c),
  /** Instala o Ponytail onde faltar (ao ligar o botão das Configurações). `ok` falso = sem internet ou erro do instalador. */
  ponytailInstalar: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.ponytailInstalar),
  voiceTestTranscription: (c: VoiceComponent): Promise<VoiceSelfTest> =>
    ipcRenderer.invoke(Channels.voiceTestTranscription, c),
  androidToolchainStatus: (): Promise<AndroidToolchainStatus> => ipcRenderer.invoke(Channels.androidToolchainStatus),
  androidToolchainInstall: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(Channels.androidToolchainInstall),
  authStatus: (): Promise<{ authenticated: boolean }> => ipcRenderer.invoke(Channels.authStatus),
  authLogin: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.authLogin),
  authLoginCancel: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.authLoginCancel),
  authLoginCode: (code: string): Promise<ClaudeLoginCodeResult> => ipcRenderer.invoke(Channels.authLoginCode, code),
  authLoginStateNow: (): Promise<ClaudeLoginState> => ipcRenderer.invoke(Channels.authLoginState),
  onAuthLoginState: (cb: (state: ClaudeLoginState) => void): (() => void) => on(Channels.authLoginState, cb),
  authLogout: (): Promise<ClaudeAuthStatus> => ipcRenderer.invoke(Channels.authLogout),
  claudeAccountsList: (): Promise<ClaudeAccountView[]> => ipcRenderer.invoke(Channels.claudeAccountsList),
  claudeAccountsAdd: (): Promise<AddClaudeAccountResult> => ipcRenderer.invoke(Channels.claudeAccountsAdd),
  claudeAccountsRelogin: (id: string): Promise<ReloginResult> => ipcRenderer.invoke(Channels.claudeAccountsRelogin, { id }),
  claudeAccountsRename: (id: string, label: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(Channels.claudeAccountsRename, { id, label }),
  claudeAccountsReorder: (ids: string[]): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.claudeAccountsReorder, { ids }),
  claudeAccountsRemove: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(Channels.claudeAccountsRemove, { id }),
  claudeAccountsSetEnabled: (id: string, on: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(Channels.claudeAccountsSetEnabled, { id, on }),
  claudeAccountsUsage: (force?: boolean, accountId?: string): Promise<AccountUsageResult[]> =>
    ipcRenderer.invoke(Channels.claudeAccountsUsage, { force: force === true, ...(accountId ? { accountId } : {}) }),
  claudeAccountsUseForConversation: (convId: string, accountId: string, continueTask?: boolean): Promise<UseAccountResult> =>
    ipcRenderer.invoke(Channels.claudeAccountsUseForConversation, { convId, accountId, continueTask: continueTask === true }),
  claudeAccountsAutoSwitch: (on?: boolean): Promise<boolean> =>
    ipcRenderer.invoke(Channels.claudeAccountsAutoSwitch, typeof on === 'boolean' ? { on } : {}),
  typeSafePauseStatus: (): Promise<TypeSafePauseStatus> => ipcRenderer.invoke(Channels.typesafePauseStatus),
  onTypeSafePaused: (cb: (status: TypeSafePauseStatus) => void): (() => void) => on(Channels.typesafePaused, cb),
  codexStatus: (): Promise<CodexStatus> => ipcRenderer.invoke(Channels.codexStatus),
  codexLogin: (): Promise<{ ok: boolean; message?: string }> => ipcRenderer.invoke(Channels.codexLogin),
  codexLogout: (): Promise<void> => ipcRenderer.invoke(Channels.codexLogout),
  sandboxInfo: (): Promise<{ root: string }> => ipcRenderer.invoke(Channels.sandboxInfo),
  sandboxCreate: (): Promise<SandboxCreateResult> => ipcRenderer.invoke(Channels.sandboxCreate),
  centralRoute: (req: CentralRouteRequest): Promise<CentralRouteResult> => ipcRenderer.invoke(Channels.centralRoute, req),
  centralCorrection: (c: CentralCorrection): Promise<void> => ipcRenderer.invoke(Channels.centralCorrection, c),
  providersStatus: (): Promise<ProvidersStatus> => ipcRenderer.invoke(Channels.providersStatus),
  onProvidersChanged: (cb: (status: ProvidersStatus) => void): (() => void) => on(Channels.providersChanged, cb),
  deepseekBalance: (): Promise<DeepSeekBalance | null> => ipcRenderer.invoke(Channels.deepseekBalance),
  kimiUsage: (): Promise<KimiUsage | null> => ipcRenderer.invoke(Channels.kimiUsage),
  kimiTestConnection: (apiKey: string): Promise<KimiConnectionResult> =>
    ipcRenderer.invoke(Channels.kimiTestConnection, apiKey),

  // agent
  startAgent: (opts: StartAgentOptions): Promise<{ ok: boolean; claudeAccountId?: string }> =>
    ipcRenderer.invoke(Channels.agentStart, opts),
  outboxList: () => read(Channels.outboxList),
  outboxReplace: (conversationId, items) => ipcRenderer.invoke(Channels.outboxReplace, { conversationId, items }),
  injectNow: (convId, text, images, files, fileRefs, messageUuid, mcpTaskId) =>
    ipcRenderer.invoke(Channels.agentInjectNow, convId, text, images, files, fileRefs, messageUuid, mcpTaskId),
  sendMessage: (
    convId: string,
    text: string,
    images?: ImageAttachment[],
    files?: FileAttachment[],
    fileRefs?: FileRefAttachment[],
    messageUuid?: string,
    messageKind?: AgentMessageKind,
    mcpTaskId?: string
  ): Promise<void> =>
    ipcRenderer.invoke(Channels.agentSend, convId, text, images, files, fileRefs, messageUuid, messageKind, mcpTaskId),
  waitTurnEnd: (convId: string): Promise<TurnEndWait> => ipcRenderer.invoke(Channels.agentWaitTurnEnd, convId),
  interrupt: (convId: string, opts?: { restart?: boolean; messageUuid?: string }): Promise<AgentInterruptResult> =>
    opts ? ipcRenderer.invoke(Channels.agentInterrupt, convId, opts) : ipcRenderer.invoke(Channels.agentInterrupt, convId),
  stopTask: (convId: string, taskId: string): Promise<boolean> => ipcRenderer.invoke(Channels.agentStopTask, convId, taskId),
  setBypass: (convId: string, on: boolean): Promise<void> =>
    ipcRenderer.invoke(Channels.agentSetBypass, convId, on),
  respondPermission: (convId: string, res: PermissionResponse): Promise<void> =>
    ipcRenderer.invoke(Channels.agentPermissionResponse, convId, res),
  holdQuestion: (convId: string, id: string, paused: boolean): Promise<number | null> =>
    ipcRenderer.invoke(Channels.agentQuestionHold, convId, id, paused),
  disposeAgent: (convId: string): Promise<void> => ipcRenderer.invoke(Channels.agentDispose, convId),
  refreshUsage: (convId: string): Promise<void> => ipcRenderer.invoke(Channels.agentRefreshUsage, convId),
  getTokenUsageHistory: (convId: string): Promise<TokenUsageHistory> =>
    read(Channels.tokenUsageHistory, convId),
  getTurnTimeTotals: (convId: string): Promise<TurnTimeTotals> => read(Channels.turnTimeTotals, convId),
  listContextTurns: (convId: string): Promise<ContextTurnSummary[]> => read(Channels.contextTurnsList, convId),
  readContextTurn: (convId: string, turnId: string, parentToolUseId?: string): Promise<ContextTurnDetail | null> =>
    read(Channels.contextTurnsRead, convId, turnId, parentToolUseId),
  countContextExact: (convId: string): Promise<ContextExactCount> => invokeRead(NETWORK_READ_DEADLINE_MS, Channels.contextTurnsCountExact, convId),
  revealSecret: (name: string): Promise<string | null> => ipcRenderer.invoke(Channels.secretsReveal, name),
  onContextTurnsChanged: (cb: (event: ContextTurnChanged) => void): (() => void) => on(Channels.contextTurnsChanged, cb),
  officeMockupUrl: (req: MockupRequest): Promise<MockupUrlResult> => ipcRenderer.invoke(Channels.officeMockupUrl, req),
  officeMockupCapture: (req: MockupRequest): Promise<MockupCaptureResult> => ipcRenderer.invoke(Channels.officeMockupCapture, req),
  officeAgentFile: (name: string): Promise<Uint8Array | null> => ipcRenderer.invoke(Channels.officeAgentFile, name),
  officeCallsState: (state: OfficeCallsState): Promise<void> => ipcRenderer.invoke(Channels.officeCallsState, state),
  onOfficeCallOpen: (cb: (e: OfficeCallOpen) => void): (() => void) => on(Channels.officeCallOpen, cb),
  feedbackDiagnostico: (): Promise<FeedbackDiagnostico> => ipcRenderer.invoke(Channels.feedbackDiagnostico),
  tarefasList: (): Promise<TarefaVista[]> => ipcRenderer.invoke(Channels.tarefasList),
  onTarefasChanged: (cb: (tarefas: TarefaVista[]) => void): (() => void) => on(Channels.tarefasChanged, cb),
  tarefasAcao: (pedido: TarefaAcaoPedido): Promise<Validado<TarefaVista | null>> => ipcRenderer.invoke(Channels.tarefasAcao, pedido),
  onTarefaAbrirConversa: (cb: (e: { convId: string }) => void): (() => void) => on(Channels.tarefaAbrirConversa, cb),
  onAgentEvent: (cb: (e: AgentEventMsg) => void): (() => void) => on(Channels.agentEvent, cb),
  onPermissionRequest: (cb: (m: PermissionRequestMsg) => void): (() => void) =>
    on(Channels.agentPermissionRequest, cb),
  onPermissionExpired: (cb: (m: PermissionExpiredMsg) => void): (() => void) =>
    on(Channels.agentPermissionExpired, cb),
  onPoProviderDiagnostic: (cb: (m: PoProviderDiagnosticMsg) => void): (() => void) =>
    on(Channels.poProviderDiagnostic, cb),
  onMemoristaProviderDiagnostic: (cb: (m: MemoristaProviderDiagnosticMsg) => void): (() => void) =>
    on(Channels.memoristaProviderDiagnostic, cb),

  // browser
  disposeBrowser: (convId: string): Promise<void> =>
    ipcRenderer.invoke(Channels.browserDispose, convId),
  pickElement: (): Promise<PickElementResult> => ipcRenderer.invoke(Channels.browserPickElement),
  onBrowserPicked: (cb: (el: PickedElement) => void): (() => void) =>
    on(Channels.browserPicked, cb),
  onSpeechSetupProgress: (cb: (p: SpeechSetupProgress) => void): (() => void) =>
    on(Channels.speechSetupProgress, cb),
  onAndroidToolchainProgress: (cb: (line: string) => void): (() => void) =>
    on(Channels.androidToolchainProgress, cb),

  // remote control (smartfone-remote)
  remoteStart: (): Promise<RemoteInfo> => ipcRenderer.invoke(Channels.remoteStart),
  remoteStop: (): Promise<RemoteInfo> => ipcRenderer.invoke(Channels.remoteStop),
  remoteStatus: (): Promise<RemoteInfo> => ipcRenderer.invoke(Channels.remoteStatus),
  publishRemoteState: (state: RemoteStatePayload): Promise<void> =>
    ipcRenderer.invoke(Channels.remotePublishState, state),
  onRemoteSearchRequested: (cb: (request: { requestId: string; q: string }) => void): (() => void) =>
    on(Channels.remoteSearchRequested, cb),
  remoteSearchReply: (requestId: string, results: RemoteSearchResult[]): Promise<void> =>
    ipcRenderer.invoke(Channels.remoteSearchReply, requestId, results),
  buildRemoteApk: (): Promise<{ ok: boolean; apkPath?: string; message: string }> =>
    ipcRenderer.invoke(Channels.remoteBuildApk),
  onRemoteInbound: (cb: (m: RemoteInboundMsg) => void): (() => void) =>
    on(Channels.remoteInbound, cb),
  onMcpInbound: (cb: (m: McpInboundMsg) => void): (() => void) => on(Channels.mcpInbound, cb),
  onMcpCancelQueued: (cb: (m: McpCancelQueuedMsg) => void): (() => void) => on(Channels.mcpCancelQueued, cb),
  mcpRendererReady: (): Promise<void> => ipcRenderer.invoke(Channels.mcpRendererReady),
  onFundoRetomar: (cb: (m: FundoRetomarMsg) => void): (() => void) => on(Channels.fundoRetomar, cb),
  mcpTaskFailed: (taskId: string, erro: string, cancelada?: boolean): Promise<void> =>
    ipcRenderer.invoke(Channels.mcpTaskFailed, { taskId, erro, cancelada: cancelada === true }),
  onRemoteSetSkipPerms: (cb: (m: { on: boolean }) => void): (() => void) =>
    on(Channels.remoteSetSkipPerms, cb),
  onRemoteSetModel: (cb: (m: RemoteSetModelMsg) => void): (() => void) =>
    on(Channels.remoteSetModel, cb),
  onRemoteRecoveryAction: (cb: (m: { convId: string; action: 'retry' | 'cancel' }) => void): (() => void) =>
    on(Channels.remoteRecoveryAction, cb),
  onRemotePermissionResponse: (cb: (m: RemotePermissionResponseMsg) => void): (() => void) =>
    on(Channels.remotePermissionResponse, cb),
  onRemoteCentralChoose: (cb: (m: RemoteCentralChoose) => void): (() => void) => on(Channels.remoteCentralChoose, cb),
  onRemoteInterrupt: (cb: (m: { convId: string }) => void): (() => void) => on(Channels.remoteInterrupt, cb),
  onRemoteSetMode: (cb: (m: RemoteSetModeMsg) => void): (() => void) => on(Channels.remoteSetMode, cb),
  onRemoteConversationAction: (cb: (m: RemoteConversationAction) => void): (() => void) =>
    on(Channels.remoteConversationAction, cb),
  remoteUnpair: (): Promise<RemoteInfo> => ipcRenderer.invoke(Channels.remoteUnpair),
  onRemoteBuildProgress: (cb: (m: RemoteBuildProgressMsg) => void): (() => void) =>
    on(Channels.remoteBuildProgress, cb),
  onRemoteClients: (cb: (info: RemoteInfo) => void): (() => void) => on(Channels.remoteClients, cb)
}

contextBridge.exposeInMainWorld('api', api)
