// PRIMEIRO import, de propósito: na instância isolada de desenvolvimento, o
// userData muda antes de qualquer outro módulo lê-lo (ver devDataDirBoot.ts).
import './devDataDirBoot'
import { gpuModeAtBoot } from './gpuSafeModeBoot'
import { registerFeedbackIpc } from './feedbackDiagnostico'
import { app, BrowserWindow, ipcMain, dialog, Menu, Notification, powerMonitor, powerSaveBlocker, safeStorage, shell } from 'electron'
import type { MessageBoxOptions } from 'electron'
import { openUrlExternally } from './openInBrowser'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { join, basename, dirname, extname, isAbsolute } from 'node:path'
import {
  stat as fsStat,
  copyFile as fsCopyFile,
  access as fsAccess,
  readdir as fsReaddir,
  readFile as fsReadFile
} from 'node:fs/promises'
import { homedir } from 'node:os'
import { BrowserController } from './browserController'
import { playwrightBrowsersDir } from './browserInstall'
import { disposeAllAndroidSessions, disposeAndroidSession } from './android/androidSession'
import { AgentSession, type MessageOrigin } from './agentSession'
import { ProviderFailoverSession } from './providerFailover'
import { createConversationLock } from './conversationLock'
import { createStepRunner, RESUME_PREPARE_DEADLINE_MS } from './sessionSteps'
import { initSessionLog, logSession } from './sessionLog'
import { createIdleCompactor } from './agents/idleCompaction'
import { compactarEm, idleCompactAt } from './agents/sessionTuning'
import { contextLimitFor, isKimiModel } from '../shared/ipc'
import { markSendStopped, takeSendStopped } from './userStopFence'
import { stopBackgroundTask } from './backgroundTaskStop'
import { initFreezeLog, logFreezes, logMainFreeze } from './freezeLog'
import { startMainFreezeWatch, type MainFreezeWatch } from './perf/mainFreezeWatch'
import { stopEmbedHost } from './memory/embedHost'
import { startMemoryWatch } from './memoryWatch'
import { allowAutoRestart, armCrashWatchdog } from './crashWatchdog'
import { warmMemoryFileCache } from './memory/memoryFileCache'
import { readOfficeAgentFile } from './officeAgents'
import { installJsProfilingPolicy, rendererIndexMatcher } from './jsProfilingPolicy'
import { SessionLeases } from './sessionLeases'
import { AppRestartCoordinator } from './appRestart'
import { configureAppRestart, appRestart } from './appRestartRuntime'
import { armAppRelauncher } from './appRelauncher'
import { plataforma } from './platform'
import { registrarCanaisLinux } from './adminRun/canaisLinux'
import { decidirFechamento, ModoServico } from './servico/modoServico'
import { registrarCanaisServico } from './servico/canais'
import { avisarJanelaEscondida, controlarBandeja } from './servico/bandeja'
import { alvoDoApp, plataformaServicoDoSistema } from './servico/sistema'
import { linuxDepsPadrao } from './servico/linux'
import {
  idaDosSegredos, ligarCifraBasic, marcarVoltaDosSegredos, prepararSegredosNoBoot, segredosForaDoChaveiro, voltaDosSegredosNoBoot,
  type LugaresDeps
} from './servico/linuxSegredosApp'
import { linuxAdminDeps } from './adminRun/adminRunLinux'
import { hasRealEncryption } from './accounts/accountBackup'
import { RemoteServer } from './remote/remoteServer'
import { newestApk } from './remote/newestApk'
import { attachPlanningEvents } from './remote/planningBridge'
import { AppIpcBridge } from './remote/appIpcBridge'
import { isRemoteIpcEventChannel } from '../shared/remoteIpc'
import { McpInbound, type LiveSessionState, type McpSend } from './mcpInbound/mcpInbound'
import { MCP_NO_CONTINUE_WARNING, NO_LIVE_SESSION } from '../shared/mcpInbound'
import type { AccountSwitchDeps } from './accounts/switchDeps'
import { deepseekSelectable, kimiSelectable, ollamaSelectable, selectableModelIds } from '../shared/selectableModels'
import { isKimiConnected } from './kimi/kimiAuth'
import { testKimiConnection } from './kimi/kimiConnection'
import { fetchKimiUsage } from './kimi/kimiUsage'
import { registerProviderStatusIpc } from './providerStatus'
import { fetchDeepSeekBalance } from './deepseek'
import { isSandboxPath, sandboxCreateResult, sandboxRoot } from './sandbox'
import { secondInstanceReveal, wantsMinimized } from './mcpInbound/windowStartup'
import { watchRendererGone } from './mcpInbound/rendererLifecycle'
import { initScreenLog, logChildProcessGone, watchRendererRecovery, type RendererRecovery } from './rendererRecovery'
import { RelayClient } from './remote/relayClient'
import { RemotePairingStore } from './remote/remotePairing'
import { buildRemoteApk, resolveRemoteRoot } from './remote/buildApk'
import {
  AUTO_MODEL,
  Channels,
  CLAUDE_MODELS,
  DEFAULT_CONFIG,
  isAutoEffort,
  isAutoModel,
  OPENAI_MODELS,
  REMOTE_RELAY_WS,
  scrumMasterConfig,
  type BoardItemStatus
} from '../shared/ipc'
import {
  ensureConfigLoaded,
  initializeConfigPersistence,
  isConfigLoaded,
  loadConfig,
  reloadConfigPersistence,
  updateConfig
} from './config'
import { registerVoiceIpc, speak, speechParts, stopVoice, transcribe as transcribeVoice } from './voiceService'
import { registerVoiceComponentIpc } from './voiceComponents'
import { BUNDLED_VOCABULARY } from './voice/hotwords'
import { registerAndroidToolchainIpc } from './android/androidToolchainIpc'
import { claudeAuthProbe, isAuthenticated, logoutClaude } from './auth'
import { claudeAuthExpiry, claudeConnectedForCard } from './authExpiry'
import { cancelClaudeLogin, claudeLoginState, onClaudeLoginState, runClaudeLogin, submitClaudeLoginCode } from './login'
import {
  claudeAccounts,
  configureAccountLogin,
  accountSwitchDepsFor,
  conversationAccount,
  forgetConversationAccount,
  markAccountExhausted,
  observerAccountFor,
  queryAccountUsage,
  queryAllAccountsUsage,
  recordSessionRateLimit,
  resolveSessionAccount,
  startAccountSync,
  stopAccountSync,
  storableSessionAccount
} from './accounts'
import { registerClaudeAccountsIpc } from './accounts/accountsIpc'
import { machineConfigDir } from './accounts/accountDirs'
import { garantirPonytailEmTudo, rodarCliEmbutido } from './plugins/ponytail'
import { registerPonytailIpc } from './plugins/ponytailIpc'
import { askObserver, runObserverAttempt, setClaudeObserverAccounts } from './observerQuery'
import { ESPERA_MODELO, RevisaoEspera } from './po/esperaRevisao'
import { registerOutboxIpc } from './outboxIpc'
import { registerCentralIpc, type CentralIpcHandle } from './central/centralIpc'
import { codexStatus, codexLogout, initializeCodexAuthPersistence, runCodexLogin, isCodexConnected } from './codexAuth'
import { onCodexRateLimit } from './codexProxy'
import { appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { checkHookHealth, hookNotice } from './hookHealth'
import { initStore, getCacheInfo, takeTransitionLog, kvGet, kvSet, MEMORIES_DIR_KEY } from './store'
import { contarMemorias, motivoPastaInvalida, pastaDasMemorias, procurarPastasDeMemorias } from './memory/pastaMemorias'
/** Pastas que a busca sugeriu; "usar" só aceita uma destas. */
const sugestoesPastaMemorias = new Set<string>()
import { storageLifecycle } from './persistence/lifecycle'
import { LocalPostgres, localPostgresPaths } from './persistence/localPostgres'
import { machineLocalDir } from './machineLocalDir'
import { isHomol, variantProfile } from './appVariant'
import { DatabaseBackups } from './persistence/backup/databaseBackups'
import { sideOf } from './persistence/backup/switchSupport'
import { registerDatabaseBackupIpc } from './databaseBackupIpc'
import { registerBackupPasswordIpc } from './backupPasswordIpc'
import { registerGitIpc } from './git/gitIpc'
import { createGitNetwork } from './git/gitNetwork'
import { registerGitNetworkIpc } from './git/gitNetworkIpc'
import { registerWorktreeIpc } from './worktrees/worktreeIpc'
import { pastaDoAgente } from './worktrees/pastaDoAgente'
import { criarWorktree, juntarNaMain, removerWorktree } from './worktrees/worktrees'
import { abrirPr, estadoDoPr, issuesAbertas } from './github/pulls'
import { readOrigin } from './git/gitRemote'
import { isGitProjectBusy } from './git/gitProjectBusy'
import { GitNetworkChannels } from '../shared/gitNetwork'
import { loadGithubAuth } from './github/githubAuthStore'
import { lembrarPastaDoProjeto, pastaInicialDoSeletor } from './ultimaPastaProjeto'
import { createGithubLogin, wireGithubRepos } from './github/githubWiring'
import { registerGithubIpc } from './github/githubIpc'
import { registerBackupIpc } from './backupIpc'
import { createBackupService, recoverRestore, restoreWorkDir, withRestoreDeps } from './backupWiring'
import { registerBackupRestoreIpc } from './backupRestoreIpc'
import { CloudSync } from './persistence/cloudSync/cloudSync'
import { createStorageSwitchWiring } from './storageSwitchWiring'
import type { RemoteSearchResult } from '../shared/remoteSearch'
import { devDataDir } from './devDataDir'
import { markDevWindow } from './devWindowMark'
import { installDevHooks } from './devHooks'
import { createConversationWriteQueue, registerConversationQueueIpc } from './persistence/writeQueue/conversationQueueSetup'
import { parseConversationChanges } from './persistence/writeQueue/conversationChange'
import { CENTRAL_ID } from '../shared/central'
import { ConversationLeaseKeeper } from './persistence/leaseKeeper'
import { DownloadAllowlist, downloadablesFromMessages } from './downloadAllowlist'
import { BoardService } from './board/boardService'
import { startBoardPrints } from './board/printBoot'
import { startPoChat } from './poChat/poChatBoot'
import { registerPlanningIpc, type PlanningIpcHandle } from './planning/planningIpc'
import { registerHandoffIpc } from './handoffTracking/handoffIpc'
import { registerHandoffQueueIpc } from './handoffTracking/handoffQueueIpc'
import { createProjectQueue } from './handoffTracking/projectQueueBoot'
import { holdQueued, nextQueuedPrompt } from './handoffTracking/handoffQueueEdit'
import { createPoAuthorizations } from './po/poAuthorizationBoot'
import { HandoffTracker } from './handoffTracking/handoffTracker'
import { HandoffEtapasCache } from './handoffTracking/handoffEtapasView'
import { onHandoffNotice, publishHandoffNotice } from './handoffTracking/handoffNotices'
import { ScrumMaster } from './scrum/scrumMaster'
import { createScrumLogWriter, defaultScrumLogFile, readScrumLog, readScrumLogStrict } from './scrum/scrumLog'
import { createScrumFeed, setActiveScrumFeed } from './scrum/scrumFeed'
import { ScrumChatService } from './scrum/scrumChatService'
import { ScrumChatStore } from './scrum/scrumChatStore'
import { registerScrumIpc } from './scrum/scrumIpc'
import { loadPlanProgress } from './handoffTracking/entregaTools'
import { scrumEscala } from './scrum/scrumMarks'
import { setActiveScrumMaster } from './scrum/scrumRuntime'
import { SCRUM_ESCALA_ENV, type ScrumDecisao } from './scrum/scrumTypes'
import { startHandoffSweep } from './handoffTracking/handoffSweep'
import { exportFlowPdf } from './planning/flowPdfExport'
import { registerPlanningMockupsIpc } from './planning/planningMockups'
import { PlanningConversations, planningStartOptions } from './planning/planningConversations'
import { setPlanningDataRoot } from './planning/planningRoot'
import { registerConversationTitleIpc } from './titles/conversationTitleIpc'
import { Po } from './po/po'
import { runPoCommitRound } from './po/poCommitRound'
import { PoCommitWatch } from './po/poCommitWatch'
import { collectPoGitEvidence, runGit } from './po/poGit'
import { gitStatusPorcelain } from './po/poEscrita'
import { createPoLogWriter } from './po/poLog'
import { consultWithFailover } from './po/poProviders'
import { Memorista } from './memoria/memorista'
import { forgetUsedMemories, usedMemories } from './memoria/memoriasUsadas'
import {
  configureKvRepositoryOffline,
  configureLocalKvStore,
  holdLocalKvUntilSeeded,
  localKvSeeded,
  readPersistedKv,
  releaseLocalKv,
  seedLocalKvFromRepository,
  writePersistedKv
} from './persistence/kvFacade'
import { isLocalPersistedKey } from './persistence/keyRegistry'
import { LocalKvStore } from './persistence/localKvStore'
import { StorageError, type ConversationLease, type PersistenceRepository } from './persistence/types'
import { replayLocalTranscript, verifyMirroredSession } from './persistence/mirrorReplay'
import { prepareSessionResume } from './sessionResume'
import { replayDedupStore } from './persistence/replayDedup'
import { activeContextHistory, activeReplayStore, activeResumeMarker, activeSessionStore, activeTelemetry } from './persistence/activeRepository'
import { TelemetryQueue } from './persistence/writeQueue/telemetryQueue'
import { ContextHistoryQueue } from './persistence/writeQueue/contextHistoryQueue'
import { OutboxWriteQueue } from './persistence/writeQueue/outboxQueue'
import { ConversationJournal } from './persistence/writeQueue/conversationJournal'
import { registerContextIpc } from './contextSnapshot/ipc'
import { setupOfficeMockup } from './officeMockup/mockupElectron'
import { MOCKUP_SCHEME } from '../shared/officeMockup'
import { readPreviewFile } from './preview/readPreviewFile'
import { hardenPreviewWebviews, registerPrivilegedSchemes, setupPreviewProtocol } from './preview/previewProtocol'
import { OfficeCallCenter, parseCallsState } from './officeCallCenter'
import { registerMemoryReadIpc } from './memory/memoryReadIpc'
import { setOfficeCallSink } from './officeCallRuntime'
import { createSessionStorageRecovery } from './sessionStorageRecovery'
import { dailyParquetPath } from './conversationParquet'
import { startDailyParquetExport, type ParquetExportHandle } from './parquetExport'
import { configureDevQueryDelay } from './persistence/devQueryDelay'
import { relocateLocalLeftovers, type LeftoverRelocation } from './localLeftovers'
import { sessionLeaseRenewal } from './persistence/conversationWriteRecovery'
import { saveAttachments, resolvePastedPath, downloadPastedUrl, buildAttachmentNote, splitImagesForNote, stashDraftAttachment, discardDraftAttachments, promoteDraftAttachments } from './attachments'
import { startMemoryCuratorScheduler } from './memoryCurator'
import { iniciarBibliotecario } from './memoria/orquestracao/bibliotecarioApp'
import { mensagemDaPassada, type AgendaBibliotecario } from './memoria/orquestracao/bibliotecarioAgenda'
import { aquecerBusca, grafoDoMonitorPara, memoriasParecidas, pararThreadDaBusca, selectMemoriesWithBuscaNova } from './memoria/orquestracao/escolhaNova'
import type { MemoryQuery } from './memorySelectionHaiku'
import { arquivoUso, resumoDoUso } from './memoria/orquestracao/registroUso'
import { MonitorWeb } from './memoria/orquestracao/monitorWeb'
import { gravarHistoricoEm, monitorMemorias } from './memoria/orquestracao/monitor'
import { aoSkillado } from './skillado/eventos'
import { configurarRegistroDecisoes, registrarDecisao } from './decisoes/registroDecisoes'
import { skilladoDaConversa } from './skillado/skillado'
import { lerRegistroTeste } from './memoria/orquestracao/monitorRegistro'
import { definirPastaModelos } from './memoryRanker'
import { iniciarImportacao } from './importar/importacaoApp'
import { sanitizeProposal } from './memory/memorySecrets'
import { configureTaskBoard, taskLedger } from './tasks/taskRuntime'
import { buildTaskBoard, buildTaskDetail, type TaskBoardQuery } from './tasks/taskBoard'
import { startTaskReaper } from './tasks/taskReaper'
import { backupKey, configureSecretVault, configureVaultPassphrase, deleteSecret, listSecretMetadata, memoryService, readSecretForReveal, restoreVault, secretSink, secretVaultEnabled, setVaultPassphrase, vaultPassphraseStatus } from './memory/memoryRuntime'
import { startRestartGuardFile } from './restartGuardFile'
import { startSleepGuard } from './sleepGuard'
import * as electronUpdater from 'electron-updater'
import { AppUpdateService, type UpdaterLike } from './appUpdate/appUpdateService'
import { createUpdateLog } from './appUpdate/updateLog'
import { devUpdateDryInstall, devUpdateFeedConfigPath } from './appUpdate/devUpdateFeed'
import { UpdateInstaller, type ShutdownStep } from './appUpdate/updateInstaller'
import { fastSwapInProgress, FastUpdateStager, launchSwap } from './appUpdate/fastSwap'
import { killProcessTree, listInstallDirProcesses } from './appUpdate/installDirProcesses'
import { INSTALL_MARKER_FILENAME, describeInstallOutcome, readAndClearInstallMarker, writeInstallMarker } from './appUpdate/installMarker'
import { setupTarefasApp } from './tarefas/appWiring'
import { ligarAvisoCelular } from './tarefas/destinoCelular'
import { tarefasServico } from './tarefas/runtime'
import { createFundoStore } from './fundo/fundoStore'
import { configureFundoRuntime } from './fundo/runtime'
import { createFundoMonitor } from './fundo/fundoMonitor'
import { esperaFundoDeTeste } from './fundo/tarefaSdk'
import { entregarResposta, isPerguntaLivre, responderPerguntaLivre } from './questionCards'
import { executarRodadaMonitor } from './tarefas/rodadaMonitor'
import { ferramentasDaRodada } from './tarefas/ferramentasRodada'
import { BrilhoDasTarefas, criarIsBusy } from './tarefas/acordado'
import { brilhoDoSistema } from './tarefas/brilhoLinux'
import { windowsControl } from './windowsControl/service'
import { validarPedidoDeControle } from './windowsControl/helperCommand'
import { chromeBridgeStatus, openInstall as openChromeInstall, startChromeBridge, stopChromeBridge } from './chromeBridge/runtime'
import { pickElementInChrome } from './chromeBridge/pickElement'
import { chromeBridge } from './chromeBridge/state'
import { patchSemSuporte, registrarCanaisDoSuporte, type CanaisDoSuporte } from './suporteRemoto/canais'
import { definirArquivoDoRegistro } from './suporteRemoto/runtime'
import { discoverSkills } from './skillDiscovery'
import { readProjectIcon } from './projectIcon'
import { folderContents } from './folderContents'
import { apagarLogoEscolhida, gravarLogoEscolhida, lerLogoEscolhida, LOGO_EXTENSOES } from './projectIconOverride'
import { createProjectColorService, parseProjectColorCwds } from './projectColorStore'
import { detectProjectColor } from './projectColorScan'
import { decodeWithNativeImage } from './projectColorImage'
import { resolveProjectIdentity } from './persistence/projectIdentity'
import { acharPastasDosProjetos } from './persistence/acharPastas'
import { isSandboxProjectPath } from '../shared/projectColor'
import { gitRepoOf } from './mcpInbound/gitRepoOf'
import { skillSync, type SkillSyncTarget } from './skills/skillSync'
import { activeSkillKits, skillKitRoot } from './skillKits'
import { skillNames as skillNamesIn } from './skillDirs'
import { skillTierRows } from './skills/skillTiers'
import { registrarSkillRepetidas } from './skills/skillRepetidasIpc'
import { registrarNovosModelos } from './novosModelos'
import { devUserHome } from './devDataDir'
import { autoModelCandidates, resolveAutoStart, type AutoLivePair, type AutoStartDecision } from './typesafe'
import { typeSafePause, TYPESAFE_BLOCKING_TIMEOUT_MS } from './typesafe/pause'
import { typeSafeConfigured } from './typesafe/client'
import { listProjectDir, MENTION_IGNORE } from './projectFiles'
import { revealFile } from './revealFile'
import type {
  AgentMessageKind,
  TurnEndWait,
  ChatEvent,
  AppConfig,
  AppUpdateState,
  FileAttachment,
  FileBytes,
  FileRefAttachment,
  ImageAttachment,
  MentionHit,
  ProjectDirListing,
  ProjectNode,
  ProjectTree,
  ResolvedPastedRef,
  SkillInfo,
  SkillTierRow,
  PermissionResponse,
  RemoteStatePayload,
  StartAgentOptions,
  PostgresConnectionDraft,
  ConversationQueryDto,
  SecretVaultItem,
  MemoryConflictItem,
  TokenUsageHistory,
  TurnTimeTotals
} from '../shared/ipc'
import { interactiveListener, routeInteractiveReads } from './interactiveReadIpc'

// Antes de qualquer `ipcMain.handle`: as leituras que a tela espera vão às
// conexões reservadas do PostgreSQL (interactiveReadIpc.ts).
routeInteractiveReads(ipcMain)

let mainWindow: BrowserWindow | null = null
let stopMemoryCurator: (() => void) | null = null
let stopBibliotecario: (() => void) | null = null
let agendaBibliotecario: AgendaBibliotecario | null = null
let stopImportacao: (() => void) | null = null
let stopTaskReaper: (() => void) | null = null
let stopHandoffSweep: (() => void) | null = null
let stopRestartGuardFile: (() => void) | null = null
let mainFreezeWatch: MainFreezeWatch | null = null
let stopSleepGuard: (() => void) | null = null
/** O brilho mínimo enquanto o PC fica acordado só pelas tarefas (tarefas/acordado.ts). */
const brilhoDasTarefas = new BrilhoDasTarefas(brilhoDoSistema(plataforma().brilhoTela), (line) => authLog(line))
let stopMemoryWatch: (() => void) | null = null
/** Handlers planning:* e os vigias de pasta deles (fechados ao sair). */
let planningIpc: PlanningIpcHandle | null = null
/** O HTML do agente na TV do Escritório (protocolo agent-mockup + janela de captura). */
let officeMockup: ReturnType<typeof setupOfficeMockup> | null = null
/** Vigia do trabalho em segundo plano (fundo/); a tela pronta pode chegar antes dele. */
let fundoMonitor: ReturnType<typeof createFundoMonitor> | null = null
let fundoTelaPronta = false
/** Handlers central:* e o índice de conversas da Central (aquecido depois do armazenamento). */
let centralIpc: CentralIpcHandle | null = null
// Os planejamentos moram na pasta de dados do app (<dataDir>/planning/<projeto>/),
// a mesma das memórias: acompanham o usuário entre PCs. Lida a cada chamada —
// o usuário pode trocar a pasta de dados com o app aberto.
setPlanningDataRoot(() => getCacheInfo().dir)
let closeRequested = false
let closeReady = false
let closeRequestTimer: ReturnType<typeof setInterval> | null = null
// Tela morta (renderer caiu) ou travada: recarga sozinha e fechamento sem esperá-la.
let rendererRecovery: RendererRecovery | null = null
let windowCloseInFlight = false
let quitRequested = false
let quitReady = false
// Modo serviço (servico/): com ele ligado o X esconde, a janela não desacelera em
// segundo plano e um ícone na bandeja traz o "Sair". Desligado, nada muda.
const pastaServico = join(app.getPath('userData'), 'servico')
// Linux com o modo ligado: os logins ficam fora do chaveiro — decidido ANTES do ready.
prepararSegredosNoBoot(pastaServico, (nome, valor) => app.commandLine.appendSwitch(nome, valor))
const segredosLinux: LugaresDeps = {
  userData: app.getPath('userData'),
  dadosDir: () => getCacheInfo().dir,
  nuvem: async () =>
    storageLifecycle.status().backend === 'postgres' && sideOf((await storageLifecycle.postgresSettings()).postgresTarget) === 'nuvem',
  arquivosProtegidos: () => ['', '-wal', '-shm'].map((fim) => join(machineLocalDir(), `config.db${fim}`))
}
const modoServico: ModoServico = new ModoServico({
  pasta: pastaServico,
  plataforma: plataformaServicoDoSistema(process.platform, () =>
    linuxDepsPadrao({
      pastaServico,
      recursosDir: () =>
        [join(process.resourcesPath ?? '', 'linux-servico'), join(app.getAppPath(), 'resources', 'linux', 'servico')].find((d) => existsSync(d)) ?? null,
      segredos: { ida: () => idaDosSegredos(pastaServico, segredosLinux), voltar: () => marcarVoltaDosSegredos(pastaServico) }
    })
  ),
  alvo: () =>
    alvoDoApp({
      empacotado: app.isPackaged,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      marcaTroca: modoServico.marcaTroca,
      postgresBin: postgresPaths().binDir,
      env: process.env
    }),
  log: (linha) => authLog(linha),
  // Linux: o app reabre para valer o "fora do chaveiro" (o aviso na tela sai antes).
  reabrir: () =>
    setTimeout(() => {
      app.relaunch()
      app.quit()
    }, 1500)
})
let storageClosePromise: Promise<void> | null = null
let parquetExport: ParquetExportHandle | null = null
let restartAfterStorageTransition = false
const pendingStorageFlushes = new Map<
  string,
  { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
>()

configureAppRestart(new AppRestartCoordinator({
  arm: () => armAppRelauncher({
    packaged: app.isPackaged, appRoot: app.getAppPath(), resourcesPath: process.resourcesPath,
    userData: app.getPath('userData'), executable: process.execPath, pid: process.pid,
    createdAt: process.getCreationTime(), portableExecutable: process.env.PORTABLE_EXECUTABLE_FILE,
    appImage: process.env.APPIMAGE
  }),
  flush: async () => {
    if (quitRequested || closeRequested) throw new Error('Outro fechamento já está em andamento.')
    await requestStorageFlush()
  },
  quit: () => app.quit(),
  report: (message) => console.warn('[app-restart]', message)
}))

// One independent agent session per conversation — they run concurrently, so
// switching/sending in one conversation never cancels another's running task.
const sessions = new Map<string, ProviderFailoverSession>()
/** Conversas cuja mensagem o usuário parou antes de o main enviá-la: a próxima leva o aviso. */
const stoppedBeforeSend = new Set<string>()
/** Pasta do projeto de cada conversa viva. O quadro é por projeto, e quem
 *  precisa dela (PO) age fora do caminho onde `opts.cwd` está em escopo. */
const sessionCwds = new Map<string, string>()
/** O par modelo+esforço em que cada conversa com alguma dimensão em Automático
 *  está rodando AGORA. Existe primeiro por custo de boot: o par é fixo pela vida
 *  da sessão do SDK, então mudar de par obriga a recriar a sessão — e recriá-la
 *  quando a escolha do turno repete a anterior seria pagar um boot por nada. O
 *  `decided` diz, POR DIMENSÃO, se o valor saiu de uma decisão do TypeSafe: só a
 *  dimensão decidida entra na histerese do turno seguinte (ver `AutoLivePair`
 *  em `typesafe/execution.ts`). */
const autoSessions = new Map<string, AutoLivePair>()
/** Conversas que são sessões do Agent Manager (Tela de Planejamento): não
 *  alimentam quadro, PO nem memorista (ver planning/planningConversations.ts). */
const planningConversations = new PlanningConversations()

// Which files the agent actually offered for download. Fed from the event tee
// below, consulted by the `fileDownload` handler.
const downloadAllowlist = new DownloadAllowlist()
// Prazos por passo das operações que trocam a sessão (sessionSteps.ts): o lock
// da conversa não tem prazo; cada passo que pode travar dentro dele tem.
const sessionSteps = createStepRunner()
// Lease de cada conversa com sessão viva (sessionLeases.ts): aquisição com
// prazo, lease atrasado solto ao chegar, keeper de uma operação nunca
// sobrescrito pelo de outra.
const sessionLeases = new SessionLeases<ConversationLeaseKeeper, PersistenceRepository>({
  repository: () => storageLifecycle.repository(),
  steps: sessionSteps,
  keeper: (convId, lease, isInstalled) => newLeaseKeeper(convId, lease, isInstalled)
})

/** Lease sendo solto no fim do turno (onTurnComplete), por conversa. */
const turnLeaseReleases = new Map<string, Promise<void>>()
/** Prazo máximo do `agent:wait-turn-end`: depois dele a fila segue mesmo assim. */
const TURN_END_WAIT_MS = 45_000

async function releaseSessionLease(convId: string): Promise<void> {
  await sessionLeases.release(convId)
}

async function acquireSessionLease(convId: string): Promise<{ repository: PersistenceRepository; lease: ConversationLease }> {
  return sessionLeases.acquire(convId)
}

function newLeaseKeeper(convId: string, lease: ConversationLease, isInstalled: () => boolean): ConversationLeaseKeeper {
  // Only a lease that provably moved to another installation ends the session.
  // Killing a running turn because one heartbeat could not reach Postgres is
  // what made tasks die mid-run on a connection blip; the keeper retries those.
  // A database that is really gone still lands on the `postgres-offline` path,
  // which waits for the turn to go idle before disposing the session.
  // O heartbeat segue o repositório ATIVO, não o da aquisição: depois de uma
  // reconexão automática o antigo está fechado (pool encerrado) e renovar nele
  // falharia até o lease vencer com o turno ainda rodando. Offline, `repository()`
  // lança STORAGE_OFFLINE — transitório para o keeper, que tenta de novo.
  // `async` de propósito: o `throw` síncrono de `repository()` vira promessa
  // rejeitada, que o `.catch` do `release()` do keeper absorve (síncrono, ele
  // escaparia como rejeição não tratada no descarte das sessões offline).
  const leaseRepository = {
    renewConversationLease: async (held: ConversationLease) =>
      storageLifecycle.repository().renewConversationLease(held),
    releaseConversationLease: async (held: ConversationLease) =>
      storageLifecycle.repository().releaseConversationLease(held)
  }
  const keeper: ConversationLeaseKeeper = new ConversationLeaseKeeper(leaseRepository, lease, {
    onLost: (error) => {
      if (!isInstalled()) return
      sessionLeases.forget(convId, keeper)
      // Descartada = fora do mapa na hora: ninguém envia para ela. O turno de
      // tarefa MCP que estava aberto nela se perdeu (erro, nunca `rodando`).
      const lost = sessions.get(convId)
      logSession('lease-lost', { convId, reason: 'lease-lost', background: !!lost?.hasBackgroundWork() })
      sessions.delete(convId)
      lost?.dispose()
      // O dispose não emite fim de turno: sem isto o acompanhamento seguiria
      // contando tempo ativo de um turno que morreu com o lease.
      handoffTracker.sessionEnded(convId)
      if (lost) mcpInbound.onSessionInstalled(convId)
      send(Channels.agentEvent, {
        convId,
        event: { kind: 'error', id: randomUUID(), text: `Lease perdido: ${error.message}` }
      })
    },
    onTransientFailure: (error) => {
      console.warn(`[lease] renovação falhou para ${convId}, tentando de novo:`, error)
    }
  }).start()
  return keeper
}

/** `prepareSessionResume` com prazo total (RESUME_PREPARE_DEADLINE_MS). Estourou:
 *  a subida falha com erro claro; a importação atrasada segue rastreada e a
 *  próxima preparação da mesma conversa espera por ela. */
function prepareSessionResumeWithin(
  repository: PersistenceRepository,
  convId: string,
  cwd: string,
  sessionId: string
): Promise<'ready' | 'missing'> {
  return sessionSteps.run(`${convId}:resume`, 'A preparação da retomada da conversa', RESUME_PREPARE_DEADLINE_MS, () =>
    prepareSessionResume(repository, convId, cwd, sessionId)
  )
}

// Um navegador por conversa: uma janela real do Chrome, aberta na primeira
// ferramenta browser_* e fechada quando a conversa é descartada ou o app sai.
const browsers = new Map<string, BrowserController>()

// O quadro de tarefas do projeto. Lê o tee de eventos da conversa, mas só o snapshot
// autoritativo do CLI; sem repositório gravável ele simplesmente não grava (o
// chat nunca pode quebrar porque o quadro não conseguiu persistir).
const board = new BoardService({
  memoriesDir: () => getCacheInfo().memoriesDir,
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  // O acompanhamento dos envios de handoff relê os cartões quando o PO (ou
  // qualquer escrita) muda o quadro. Referência preguiçosa: declarado abaixo.
  onChanged: (projectId) => {
    send(Channels.boardChanged, { projectId })
    handoffTracker.boardChanged(projectId)
  },
  // O fechamento de turno espera a auditoria do PO antes de devolver para "a
  // fazer" o que ficou em andamento — reabrir primeiro desfaria o "concluído"
  // que ele ainda ia gravar. A referência é preguiçosa de propósito: `po` é
  // declarado abaixo (ele depende do `board`), e esta função só roda quando um
  // turno termina, muito depois de os dois existirem. O tipo de retorno é
  // explícito porque sem ele o `tsc` tentaria inferir `po` para tipar `board` e
  // `board` para tipar `po` — o mesmo ciclo, agora entre os dois tipos.
  poSettled: (convId: string): Promise<void> => po.settled(convId),
  // PO desligado: o quadro é só do agente principal (nada de reabrir no fim
  // do turno nem de promover na retomada).
  poEnabled: (): boolean => (loadConfig().board ?? DEFAULT_CONFIG.board).po.enabled,
  // O drag-and-drop no Quadro controla o agente de verdade: manda mensagem
  // (reaproveitando o MESMO `AgentSession.send` do Composer, que já enfileira
  // sozinho) ou interrompe o turno (mesmo caminho de `Channels.agentInterrupt`).
  // `sessions` é módulo-privado deste arquivo — por isso a injeção, em vez de
  // o BoardService importá-lo.
  sendToSession: async (convId: string, text: string): Promise<boolean> => {
    const s = sessions.get(convId)
    if (!s) return false
    // O cartão arrastado é um pedido do usuário como o do Composer: sem o marco,
    // o PO não fecha o turno e o cartão volta para "a fazer" mesmo entregue. E,
    // como a fila do Composer, espera o turno em andamento acabar: o marco dado
    // no meio dele trocaria o pedido que o PO julga no fechamento desse turno.
    void (async () => {
      await s.waitForIdle().catch(() => undefined)
      await new Promise<void>((resolve) => setImmediate(resolve))
      await turnLeaseReleases.get(convId)?.catch(() => undefined)
      if (sessions.get(convId) !== s) return
      if (planningConversations.observed(convId)) noteUserTurn(convId, text)
      await s.send(text)
    })().catch((error: unknown) => console.warn(`[quadro] envio do cartão para ${convId} falhou:`, error))
    return true
  },
  interruptSession: async (convId: string): Promise<boolean> => {
    const s = sessions.get(convId)
    if (!s) return false
    await s.interrupt()
    return true
  },
  // A pasta com quadro (e talvez pendência) entra na vigia do git. Referência
  // preguiçosa, como `poSettled`: o vigia é declarado abaixo.
  onProject: (cwd: string): void => poCommitWatch.arm(cwd)
})
// Cada tarefa do registro (task_create dos agentes) ganha um cartão no Quadro e
// o cartão anda junto com ela (tasks/taskBoardSync.ts). Sem isto, o trabalho do
// time de agentes não aparecia no Quadro do usuário.
configureTaskBoard(board)

// A autorização do PO para commit/push, por conversa (po/poAuthorization*.ts):
// nasce do AUTORIZAR da abertura, vira rotina na fila no fechamento, some com
// REVOGAR, com o chip ou quando a fila "desta fila" esvazia.
const poAuthorizations = createPoAuthorizations({
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  read: (key) => readPersistedKv(key),
  write: (key, value) => writePersistedKv(key, value),
  publish: (map) => send(Channels.poAuthorizationsChanged, map),
  changed: (conversationId) => notifyHandoffChanged(conversationId)
})

// O PO: audita o quadro na abertura do turno (o pedido vira cartão antes de o
// trabalho começar) e no fechamento (o que terminou de fato). Escreve no
// quadro, nunca no chat; falha em silêncio.
const po = new Po({
  config: () => loadConfig().board ?? DEFAULT_CONFIG.board,
  board,
  // Uma linha por rodada em <userData>/po-decisions.log (ver po/poLog.ts).
  decisionLog: createPoLogWriter(),
  // O git da pasta entra no prompt como evidência (status, diff --stat, commits).
  gitEvidence: (cwd, sinceMs) => collectPoGitEvidence(cwd, sinceMs),
  gitStatus: (cwd) => gitStatusPorcelain(cwd),
  // O fechamento vê o próximo prompt da fila e pode SEGURÁ-lo (po/poHold.ts).
  nextPrompt: (convId) => nextQueuedPrompt(storageLifecycle.canMutate() ? storageLifecycle.repository() : null, convId),
  holdNext: async (envioId, motivo) => {
    await holdQueued(
      { repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null), changed: notifyHandoffChanged },
      envioId,
      motivo
    )
  },
  // Commit/push autorizado: a frase do usuário (abertura) e a rotina na fila (fechamento).
  authorization: (convId) => poAuthorizations.authorization(convId),
  authorize: (convId, op) => poAuthorizations.authorize(convId, op),
  queueRoutine: (convId, routine) => poAuthorizations.queueRoutine(convId, routine),
  // O fechamento cria o cartão `[id]` das etapas do prompt sem cartão no quadro
  // (handoffTracking/handoffOrphans.ts). Referência preguiçosa: o acompanhamento
  // é declarado abaixo, e isto só roda no fim de um turno.
  orphanEtapas: (convId) => handoffTracker.orphanEtapas(convId),
  envioEtapas: (convId) => handoffTracker.envioEtapas(convId), // e confere o placar do envio (toda etapa) contra a evidência
  diagnose: (diagnostic) => send(Channels.poProviderDiagnostic, {
    ...diagnostic,
    id: randomUUID(),
    at: Date.now()
  })
})

// O vigia do git: commit feito FORA do chat (terminal, IDE) conclui a pendência
// "a fazer" do quadro, numa rodada do PO que só pode CONCLUIR (po/poCommitWatch.ts).
const poCommitWatch = new PoCommitWatch({
  enabled: () => (loadConfig().board ?? DEFAULT_CONFIG.board).po.enabled,
  board,
  evidence: (cwd, sinceMs) => collectPoGitEvidence(cwd, sinceMs),
  judge: (input) =>
    runPoCommitRound(
      {
        board,
        model: () => (loadConfig().board ?? DEFAULT_CONFIG.board).po.model,
        consult: (request) =>
          consultWithFailover(
            { diagnose: (diagnostic) => send(Channels.poProviderDiagnostic, { ...diagnostic, id: randomUUID(), at: Date.now() }) },
            request,
            () => undefined
          )
      },
      input
    ),
  bootFolders: async () => (await storageLifecycle.repository().countConversationsByProject()).map((entry) => entry.cwd)
})

// O placar das etapas do plano para o celular (handoffTracking/handoffEtapasView.ts):
// lido do banco (só leitura, como as ferramentas entrega_*) e guardado até a
// próxima escrita do acompanhamento; o `/api/state` o lê sem esperar o banco.
const etapasCache = new HandoffEtapasCache({
  repository: () => {
    try {
      return storageLifecycle.repository()
    } catch {
      return null
    }
  }
})

// O acompanhamento dos envios de handoff (handoffTracking/): só conversas com
// `opts.handoff`; observa turnos, perguntas e o Quadro e grava status e tempo.
const handoffTracker = new HandoffTracker({
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  board,
  poEnabled: () => (loadConfig().board ?? DEFAULT_CONFIG.board).po.enabled,
  onChanged: (conversationId) => {
    send(Channels.handoffChanged, { conversationId })
    // O placar do celular relê o banco na próxima leitura do estado.
    etapasCache.invalidate(conversationId)
    // A fila do projeto revê a pasta (um plano terminou → a vez é do próximo).
    projectQueue.changed(conversationId)
    // A autorização "desta fila" acaba quando a fila da implantação esvazia.
    void poAuthorizations.expire(conversationId).catch(() => undefined)
  }
})

// A fila do projeto: um plano por vez em cada pasta deste PC; parado 30 min,
// o PO (com ferramentas e travas) decide a vez (handoffTracking/projectQueue*.ts).
const projectQueue = createProjectQueue({
  userData: app.getPath('userData'),
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  conversation: async (id) =>
    (await storageLifecycle.repository().loadConversations({ ids: [id], includeDeleted: true }).catch(() => []))[0]?.payload ?? null,
  poModel: () => (loadConfig().board ?? DEFAULT_CONFIG.board).po.model,
  notify: (conversationId) => send(Channels.handoffChanged, { conversationId }),
  publish: (snapshot) => send(Channels.handoffProjectChanged, snapshot),
  // "Rodando" na fila do projeto exige sinal de vida: o turno vivo neste processo
  // ou atividade recente — o status gravado sozinho não segura mais ninguém.
  turnRunning: (conversationId) => handoffTracker.isTurnRunning(conversationId),
  lastActivityMs: (conversationId) => handoffTracker.lastActivityMs(conversationId)
})

// O diário do SM com aviso à tela (o painel e o SM do escritório) e a resposta do agente à cobrança.
const scrumWriter = createScrumLogWriter()
const scrumFeed = createScrumFeed({ write: scrumWriter, emit: (decisao) => send(Channels.scrumChanged, { decisao }) })
setActiveScrumFeed(scrumFeed)
/** O diário inteiro, depois das escritas em fila (a tela relê no `scrumChanged`). */
const scrumHistory = async (): Promise<ScrumDecisao[]> => {
  await scrumWriter.idle()
  return readScrumLog()
}

// O Scrum Master (scrum/): a cada passada da varredura, cobra a etapa que passou
// do prazo (150/200/300%), corta o agente travado e, no 300%, pode parar o envio.
const scrumMaster = new ScrumMaster({
  tracker: handoffTracker,
  liveConversations: () => [...sessions].filter(([, s]) => s.liveOptions().handoff && s.isAlive()).map(([id]) => id),
  interrupt: async (convId) => (await sessions.get(convId)?.interruptForScrum()) ?? false,
  send: async (convId, text) => sessions.get(convId)?.send(text),
  config: () => scrumMasterConfig(loadConfig().board ?? DEFAULT_CONFIG.board),
  conversation: async (id) =>
    (await storageLifecycle.repository().loadConversations({ ids: [id], includeDeleted: true }).catch(() => []))[0]?.payload ?? null,
  ask: askObserver,
  log: scrumFeed.log,
  publish: (convId, texto) => void publishHandoffNotice(convId, 'scrum', texto),
  history: scrumHistory,
  escala: scrumEscala(process.env[SCRUM_ESCALA_ENV], app.isPackaged)
})
setActiveScrumMaster(scrumMaster)

/** Uma escrita fora do acompanhamento (faixa, SEGURAR do PO): a tela relê e a fila do projeto revê a pasta. */
function notifyHandoffChanged(conversationId: string): void {
  send(Channels.handoffChanged, { conversationId })
  etapasCache.invalidate(conversationId)
  projectQueue.changed(conversationId)
  void poAuthorizations.expire(conversationId).catch(() => undefined)
}

// O memorista: o terceiro observador. Lê o fim de cada turno e grava sozinho o
// que vale lembrar amanhã. A memória e o cofre são funções, não valores: os dois
// só existem depois que a pasta de dados ativa carrega (`configureMemoryRuntime`),
// muito depois deste módulo ser avaliado — capturar o valor aqui congelaria um
// `null` e o observador nunca escreveria nada.
const memorista = new Memorista({
  config: () => loadConfig().memorista ?? DEFAULT_CONFIG.memorista,
  memory: () => memoryService(),
  vault: () => secretSink(),
  // O que o agente já tinha em mãos neste turno: um fato já injetado não vira
  // memória nova, vira duplicata (ver memoriasUsadas.ts).
  usedMemories: (convId) => usedMemories(convId),
  diagnose: (diagnostic) => send(Channels.memoristaProviderDiagnostic, {
    ...diagnostic,
    id: randomUUID(),
    at: Date.now()
  })
})

/**
 * Um pedido do usuário começou um turno (Composer, ou o cartão arrastado para
 * "fazendo"). Retomada e recuperação de turno não passam por aqui.
 * - PO: começa a ABERTURA e guarda o pedido que o fechamento vai julgar;
 * - quadro: o que o fim do turno anterior devolveu volta para "em andamento"
 *   sem depender do PO (`BoardService.resumeTurn`, nunca rejeita);
 * - memorista: é a mensagem do usuário que pode ENSINAR algo.
 */
function noteUserTurn(convId: string, text: string): void {
  const cwd = sessionCwds.get(convId) ?? ''
  po.noteUserMessage(convId, cwd, text)
  void board.resumeTurn(convId, cwd, text)
  memorista.noteUserMessage(convId, cwd, text)
  // PO ligado: revisa os cartões que esperam o usuário e avisa na tela (não segura o envio).
  if (loadConfig().board?.po?.enabled !== false && cwd) void revisaoEspera.revisar(convId, cwd)
}

/** O aviso "estes cartões que esperavam você parecem resolvidos/obsoletos" (po/esperaRevisao.ts). */
const revisaoEspera = new RevisaoEspera({
  cartoes: (convId, cwd) => board.list(cwd, { conversationId: convId }),
  mensagens: async (convId) => {
    const repo = storageLifecycle.canMutate() ? storageLifecycle.repository() : null
    const [conv] = repo ? await repo.loadConversations({ ids: [convId], digest: true }) : []
    const msgs = conv?.payload?.messages
    return Array.isArray(msgs) ? (msgs as Array<{ kind?: string; ts?: number; text?: string; injected?: boolean }>) : []
  },
  // As 6 conversas mais recentes do projeto (ponytail: as mais antigas não entram; aumentar se faltar evidência).
  outrasConversas: async (cwd, convId, desdeMs) => {
    const repo = storageLifecycle.canMutate() ? storageLifecycle.repository() : null
    if (!repo) return []
    const convs = await repo.loadConversations({ cwds: [cwd], perProject: 6, digest: true })
    return convs
      .filter((c) => c.id !== convId && Date.parse(c.updatedAt) > desdeMs && Array.isArray(c.payload?.messages))
      .map((c) => c.payload.messages as Array<{ kind?: string; ts?: number; text?: string; injected?: boolean }>)
  },
  memorias: async (texto) => {
    const dir = getCacheInfo().memoriesDir
    // Na thread da busca: aqui no processo principal travava a janela.
    return dir ? memoriasParecidas(dir, texto, 3) : []
  },
  perguntar: async (prompt, conversationId) => {
    const r = await runObserverAttempt({ prompt, model: ESPERA_MODELO, provider: 'claude', conversationId })
    return r.state === 'completed' ? r.text : null
  },
  enviar: (convId, itens) => send(Channels.poAvisoEspera, { convId, itens }),
  arquivoCache: join(app.getPath('userData'), 'po', 'revisao-espera.json'),
  log: (linha) => console.log(linha)
})

// O Quadro e o SM no celular (shared/remoteIpc.ts): os canais da lista registram
// pela ponte, que repassa ao ipcMain e guarda o listener para o POST /api/ipc.
const appIpc = new AppIpcBridge((channel, listener) => ipcMain.handle(channel, listener), interactiveListener)
// Ligado depois que a ponte do celular existe (o `remote` mais abaixo).
let forwardAppIpcEvent: ((channel: string, payload: unknown) => void) | null = null

function send(channel: string, payload: unknown): void {
  // board:changed e scrum:changed também vão a cada celular, com ou sem janela.
  if (isRemoteIpcEventChannel(channel)) forwardAppIpcEvent?.(channel, payload)
  const window = mainWindow
  if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
  try {
    window.webContents.send(channel, payload)
  } catch {
    // Renderer teardown can race a final status/change notification.
  }
}

function requestRendererCloseFlush(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!closeRequested) {
    closeRequested = true
    send(Channels.appCloseRequested, null)
  }
  // Tela morta ou travada nunca responde ao pedido: o X ficava sem efeito e só
  // matando o processo. A fila de gravação mora no main e é drenada igual.
  if (rendererRecovery?.isDown()) {
    void completeWindowClose()
    return
  }
  if (!closeRequestTimer) {
    closeRequestTimer = setInterval(() => send(Channels.appCloseRequested, null), 100)
    closeRequestTimer.unref?.()
  }
}

/** A tela já entregou tudo à fila (ou não existe mais): fecha a janela e, no quit, o app. */
async function completeWindowClose(): Promise<void> {
  if (!closeRequested || !mainWindow || windowCloseInFlight) return
  windowCloseInFlight = true
  if (closeRequestTimer) clearInterval(closeRequestTimer)
  closeRequestTimer = null
  const windowToClose = mainWindow
  if (quitRequested) {
    // Some na hora, e o fechamento da persistência (prazo de ~2 s, o resto
    // no diário) corre por trás.
    if (!windowToClose.isDestroyed()) windowToClose.hide()
    await closeStorageForQuit()
  }
  closeReady = true
  setImmediate(() => {
    if (!windowToClose.isDestroyed()) windowToClose.close()
    if (quitRequested) {
      quitReady = true
      app.quit()
    }
  })
}

// O PostgreSQL embutido: binários em resources/postgres (instalado) ou
// out/postgres (desenvolvimento); dados em %LOCALAPPDATA%\agent-code.
const postgresPaths = (): ReturnType<typeof localPostgresPaths> =>
  localPostgresPaths([process.resourcesPath, join(app.getAppPath(), 'out'), join(process.cwd(), 'out')], machineLocalDir())
const localPostgres = new LocalPostgres(postgresPaths)

// Backups do banco (pg_dump do PostgreSQL embutido) em <pasta de dados>\backups:
// o diário em segundo plano, o de antes de uma troca/restauração e a lista das
// Configurações (persistence/backup).
const databaseBackups = new DatabaseBackups({
  binDir: () => postgresPaths().binDir,
  backupsDir: () => join(getCacheInfo().dir, 'backups'),
  // Os .dump de antes da transição ficaram na pasta antiga: seguem na lista.
  legacyBackupsDir: () => {
    const legacy = getCacheInfo().legacyDir
    return legacy ? join(legacy, 'backups') : null
  },
  tempDir: () => join(machineLocalDir(), 'backups-tmp'),
  appVersion: app.getVersion(),
  activeSource: async () => {
    const active = await storageLifecycle.activeSide()
    return active ? { side: sideOf(active.target), draft: active.draft } : null
  },
  sides: async () => {
    const activeSide =
      storageLifecycle.status().backend === 'postgres' ? sideOf((await storageLifecycle.postgresSettings()).postgresTarget) : null
    return { activeSide, cloudEnabled: activeSide === 'nuvem' }
  },
  log: (line) => authLog(line),
  changed: () => send(Channels.storageBackupsChanged, null)
})

// Backup em arquivo (backup/service): os dois arquivos (conversas e restante) na
// pasta escolhida pelo usuário — ou em Documentos — com a rotina diária e a de
// dados parados. Substitui o pg_dump diário de antes.
const backupService = createBackupService({
  appVersion: app.getVersion(),
  documentsDir: () => {
    // Instância isolada de teste: nunca grava na pasta Documentos real.
    const devHome = devUserHome()
    if (devHome) return join(devHome, 'Documents')
    try {
      return app.getPath('documents')
    } catch {
      return homedir()
    }
  },
  userDataDir: () => app.getPath('userData'),
  dataDir: () => getCacheInfo().dir,
  localDir: () => getCacheInfo().localDir,
  binDir: () => postgresPaths().binDir,
  installationId: () => storageLifecycle.status().installationId,
  database: async () => {
    const active = await storageLifecycle.activeSide()
    return active ? { draft: active.draft } : null
  },
  secrets: {
    decrypt: (base64) => {
      try {
        return safeStorage.decryptString(Buffer.from(base64, 'base64'))
      } catch {
        return null
      }
    }
  },
  changed: () => void backupService.status().then((status) => send(Channels.backupChanged, status)),
  log: (line) => authLog(line)
})

// A fila de gravação (persistence/writeQueue): dona de toda escrita de conversa.
// A tela entrega a mudança e segue; o banco é atualizado em segundo plano, e o
// que não drena vai para o diário em %LOCALAPPDATA%\agent-code\fila.
const conversationQueue = createConversationWriteQueue({
  send: (channel, payload) => send(channel, payload),
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  installationId: () => storageLifecycle.status().installationId,
  lease: (convId) => {
    const held = sessionLeases.get(convId)
    if (!held) return undefined
    return {
      fence: { token: held.lease.token, fencingEpoch: held.lease.fencingEpoch },
      renew: sessionLeaseRenewal(held, () => sessionLeases.get(convId) === held)
    }
  },
  journalDir: join(machineLocalDir(), 'fila'),
  logFile: join(app.getPath('userData'), 'logs', 'fila-gravacao.log')
})

// Telemetria das sessões (llm_calls, totais, tempo de turno) e histórico do
// contexto pela mesma ideia: quem grava segue na hora; o banco recebe lotes.
const activeDataRepository = (): PersistenceRepository => storageLifecycle.repository()
const telemetryQueue = new TelemetryQueue({
  repository: () => (storageLifecycle.canMutate() ? activeTelemetry(activeDataRepository) : null),
  reader: () => activeTelemetry(activeDataRepository),
  log: (line) => console.warn(line)
})
const contextHistoryQueue = new ContextHistoryQueue({
  repository: () => (storageLifecycle.canMutate() ? activeContextHistory(activeDataRepository) : null),
  reader: () => activeContextHistory(activeDataRepository),
  log: (line) => console.warn(line)
})
// A fila de espera das conversas (mensagens enviadas com o agente ocupado): a mesma
// garantia das conversas — nova tentativa e diário em `fila/outbox`.
const outboxQueue = new OutboxWriteQueue({
  repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
  journal: new ConversationJournal(join(machineLocalDir(), 'fila', 'outbox')),
  log: (line) => console.warn(line)
})

/** Prazo do fechamento para o banco receber o que está na fila; o resto vai ao diário. */
const CLOSE_DRAIN_MS = 2_000
/** Prazo dos leases e do pool no fechamento: vencem/caem sozinhos se o banco não responder. */
const CLOSE_RELEASE_MS = 500
/** Prazo para a linha da conversa existir antes do lease, no início da sessão. */
const START_FLUSH_MS = 15_000

/** Espera `work` no máximo `ms`; estourou, segue (o que estava em curso continua). */
async function within(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([work.catch(() => undefined), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))])
  if (timer) clearTimeout(timer)
}

async function closeStorageForQuit(): Promise<void> {
  storageClosePromise ??= (async () => {
    // Fechar nunca espera o banco: drena com prazo e o resto vai ao diário,
    // reaplicado na próxima abertura. Leases soltos com prazo (vencem sozinhos);
    // o export do parquet é cancelado, não esperado.
    const started = Date.now()
    parquetExport?.cancel()
    // Backup diário (ou cópia de uma troca) em curso: o processo morre, o arquivo
    // pela metade não entra na lista, e o diário é refeito na próxima abertura.
    databaseBackups.dispose()
    backupService.dispose()
    // Tarefas agendadas: para o timer e aborta a rodada em andamento (o CLI dela morre junto).
    tarefasServico()?.parar()
    fundoMonitor?.parar()
    const [drained] = await Promise.all([
      conversationQueue.flush(null, CLOSE_DRAIN_MS),
      telemetryQueue.flush(CLOSE_DRAIN_MS),
      contextHistoryQueue.flush(CLOSE_DRAIN_MS),
      outboxQueue.flush(CLOSE_DRAIN_MS),
      tarefasServico()?.flush(CLOSE_DRAIN_MS)
    ])
    const journaled = await conversationQueue.journalPending()
    const outboxJournaled = await outboxQueue.journalPending()
    const telemetryLeft = telemetryQueue.pendingCounts()
    const contextLeft = contextHistoryQueue.pendingCount()
    await within(Promise.all([...sessionLeases.keys()].map(releaseSessionLease)), CLOSE_RELEASE_MS)
    await within(cloudSync.stop(), CLOSE_RELEASE_MS)
    await within(storageLifecycle.close(), CLOSE_RELEASE_MS)
    // Depois do pool fechado: fechar o app derruba o servidor que ele subiu.
    await localPostgres.stop().catch((error) => console.error('[postgres-local] falha ao parar:', error))
    authLog(
      `fechamento: persistência fechada em ${Date.now() - started} ms ` +
        `(fila ${drained ? 'drenada' : 'não drenou no prazo'}, ${journaled} conversa(s) e ${outboxJournaled} fila(s) de espera no diário` +
        (telemetryLeft.calls || telemetryLeft.totals || telemetryLeft.turnTimes || contextLeft
          ? `; perdidos sem banco: ${telemetryLeft.calls} chamada(s) de LLM, ${telemetryLeft.totals} total(is), ` +
            `${telemetryLeft.turnTimes} tempo(s) de turno, ${contextLeft} turno(s) de contexto)`
          : ')')
    )
  })()
  await storageClosePromise
}

function requestStorageFlush(): Promise<void> {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve()
  const requestId = randomUUID()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingStorageFlushes.delete(requestId)
      reject(new Error('O renderer não confirmou o flush de persistência.'))
    }, 15_000)
    timer.unref?.()
    pendingStorageFlushes.set(requestId, { resolve, reject, timer })
    send(Channels.storageFlushRequested, requestId)
  })
}

/** A busca do celular nas perguntas do usuário: a tela tem as conversas carregadas
 *  e devolve só os resultados (nunca as mensagens). Sem resposta em 3 s, a ponte
 *  busca com o que tem no main. */
const pendingRemoteSearches = new Map<string, (results: RemoteSearchResult[]) => void>()
function requestRendererSearch(q: string): Promise<RemoteSearchResult[]> {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.reject(new Error('sem janela'))
  const requestId = randomUUID()
  return new Promise<RemoteSearchResult[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRemoteSearches.delete(requestId)
      reject(new Error('a tela não respondeu a busca'))
    }, 3_000)
    timer.unref?.()
    pendingRemoteSearches.set(requestId, (results) => {
      clearTimeout(timer)
      resolve(results)
    })
    send(Channels.remoteSearchRequested, { requestId, q })
  })
}

const storageTransitionHooks = {
  // A tela entrega o que tem e a fila grava TUDO antes da cópia entre bancos:
  // uma mudança que ficasse para trás iria para o banco errado.
  flushRenderer: async (): Promise<void> => {
    await requestStorageFlush()
    if (!(await conversationQueue.flush(null, 60_000))) {
      throw new Error('A fila de gravação não terminou de gravar as conversas; a troca de banco foi cancelada.')
    }
  },
  waitForIdleAgents: async (): Promise<void> => {
    // The caller has already obtained explicit user confirmation. Stop live
    // work now instead of allowing a long-running turn to hold the migration.
    for (const [convId, session] of sessions) {
      session.dispose()
      handoffTracker.sessionEnded(convId)
    }
    sessions.clear()
    await Promise.all([...sessionLeases.keys()].map(releaseSessionLease))
  }
}

/** O título da conversa (o que a fila de gravação tem dela) para as mensagens; sem ele, o id. */
function conversationLabel(convId: string): string {
  const title = conversationQueue.snapshot(convId)?.title
  return typeof title === 'string' && title.trim() ? title.trim() : convId
}

// Atualização automática do app (appUpdate/): checa o feed das Releases, baixa
// em segundo plano e publica o estado para a tela; instalar é sempre pedido
// explícito (botão ou agendamento). Log em <userData>/logs/atualizacao.log.
const updateLog = createUpdateLog(app.getPath('userData'))
let appUpdate: AppUpdateService | null = null

/** O que segura a instalação agora: agente trabalhando (workStatus) ou tarefa agendada ativa. */
function updateBlockedBy(): string | null {
  const status = appRestart?.workStatus(conversationLabel)
  if (status?.blockedBy) return status.blockedBy
  if (tarefasServico()?.temAtiva()) return 'Uma tarefa agendada está em execução.'
  return null
}

/** O `autoUpdater` do electron-updater embutido no bundle; sem ele, um inerte e o log diz por quê. */
function loadAutoUpdater(): UpdaterLike {
  const candidate = (electronUpdater as { autoUpdater?: UpdaterLike }).autoUpdater
  if (candidate && typeof candidate.checkForUpdates === 'function') return candidate
  updateLog('electron-updater não veio no bundle do main: atualização automática desligada nesta build')
  return {
    autoDownload: false, autoInstallOnAppQuit: false, allowDowngrade: false, forceDevUpdateConfig: false,
    updateConfigPath: null, logger: null,
    on: () => undefined,
    checkForUpdates: async () => null,
    quitAndInstall: () => { throw new Error('Atualização automática indisponível nesta build.') }
  }
}

/** Criado no primeiro uso (depois do `ready`): o updater lê a versão e o caminho do app ao nascer. */
function appUpdateService(): AppUpdateService {
  appUpdate ??= new AppUpdateService({
    updater: loadAutoUpdater(),
    currentVersion: app.getVersion(),
    log: updateLog,
    blockedBy: updateBlockedBy,
    onChange: (state) => {
      send(Channels.updateStateChanged, state)
      // Setup baixado e conferido: já extrai a versão nova para o clique só trocar as pastas.
      const file = state.phase === 'pronta' ? appUpdate?.pendingInstaller() : null
      if (file && state.version) void fastUpdateStager()?.stage(file, state.version)
    },
    devFeedConfigPath: devUpdateFeedConfigPath(process.env, app.isPackaged, app.getAppPath()),
    // A Homol sai no repositório público do Agent Code como pré-lançamento `vX.Y.Z-homol`
    // (30/11; antes: manual, porque o fork privado dava 404) e só lê esse canal.
    channel: isHomol() ? 'homol' : null,
    // O Mac é só o fork do usuário: o feed padrão é o repositório original (sem versão de Mac, 404),
    // e uma versão de lá substituiria o fork. Versão nova: gerar o .dmg (npm run package:mac).
    manual: !isHomol() && !plataforma().atualizacaoAutomatica ? 'Atualização manual: gere a versão nova com npm run package:mac' : null
  })
  return appUpdate
}

/** Raiz de instalação: a pasta do executável no app instalado; em desenvolvimento, o
 *  repositório (cobre out/postgres, out/ms-playwright e o claude.exe de node_modules). */
function installRootDir(): string {
  return app.isPackaged ? dirname(process.execPath) : app.getAppPath()
}
const updateMarkerPath = (): string => join(app.getPath('userData'), 'logs', INSTALL_MARKER_FILENAME)

// Atualização rápida (appUpdate/fastSwap.ts): só no app instalado — em desenvolvimento a
// "pasta de instalação" é o repositório.
let fastStager: FastUpdateStager | null = null
function fastUpdateStager(): FastUpdateStager | null {
  if (!app.isPackaged || !plataforma().trocaRapidaAtualizacao) return null
  fastStager ??= new FastUpdateStager({
    log: updateLog,
    installDir: installRootDir(),
    exeName: basename(process.execPath),
    sevenZip: join(process.resourcesPath, '7zip', '7za.exe')
  })
  return fastStager
}

/** Prepara (ou espera) a extração da versão pendente; true = a troca pode ir. */
async function prepareFastSwap(): Promise<boolean> {
  const stager = fastUpdateStager()
  const service = appUpdateService()
  const file = service.pendingInstaller()
  const version = service.snapshot().version
  if (!stager || !file || !version) return false
  if (stager.readyDir(version)) return true
  return (await stager.stage(file, version)) && stager.readyDir(version) !== null
}

function launchFastSwap(): void {
  const stager = fastUpdateStager()
  const service = appUpdateService()
  const version = service.snapshot().version
  const stagedDir = stager?.readyDir(version)
  const setupFile = service.pendingInstaller()
  if (!stager || !version || !stagedDir || !setupFile) throw new Error('a versão nova não está extraída')
  launchSwap(
    {
      appPid: process.pid,
      installDir: installRootDir(),
      stagedDir,
      exeName: basename(process.execPath),
      version,
      setupFile,
      logFile: join(app.getPath('userData'), 'logs', 'atualizacao.log')
    },
    app.getPath('temp')
  )
}

/** Tudo o que `window-all-closed` e `before-quit` param hoje, mas esperado de verdade e com prazo. */
function updateShutdownSteps(): ShutdownStep[] {
  return [
    { name: 'flush da tela', timeoutMs: 16_000, run: () => requestStorageFlush() },
    {
      name: 'janela escondida',
      timeoutMs: 1_000,
      run: () => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide()
      }
    },
    { name: 'persistência (filas, leases, pool, pg_ctl stop)', timeoutMs: 60_000, run: () => closeStorageForQuit() },
    {
      name: 'sessões dos agentes',
      timeoutMs: 5_000,
      run: () => {
        for (const s of sessions.values()) s.dispose()
        sessions.clear()
      }
    },
    {
      name: 'navegadores',
      timeoutMs: 15_000,
      run: async () => {
        const open = [...browsers.values()]
        browsers.clear()
        await Promise.all([...open.map((b) => b.close()), disposeAllAndroidSessions()])
      }
    },
    {
      name: 'controle do computador e ponte do Chrome',
      timeoutMs: 5_000,
      run: () => {
        windowsControl.stop()
        stopChromeBridge()
      }
    },
    { name: 'voz', timeoutMs: 15_000, run: () => stopVoice() },
    {
      name: 'celular, relay e MCP de entrada',
      timeoutMs: 10_000,
      run: async () => {
        relay.stop()
        await Promise.all([remote.stop(), mcpInbound.stop()])
      }
    },
    {
      name: 'vigias e timers',
      timeoutMs: 5_000,
      run: () => {
        stopAccountSync()
        stopMemoryCurator?.()
        stopMemoryCurator = null
        stopBibliotecario?.()
        stopBibliotecario = agendaBibliotecario = null
        stopImportacao?.()
        stopImportacao = null
        stopTaskReaper?.()
        stopTaskReaper = null
        stopHandoffSweep?.()
        stopHandoffSweep = null
        stopRestartGuardFile?.()
        stopRestartGuardFile = null
        stopSleepGuard?.()
        stopSleepGuard = null
        brilhoDasTarefas.restaurarAoSair()
        stopMemoryWatch?.()
        stopMemoryWatch = null
        planningIpc?.close()
        planningIpc = null
        centralIpc?.dispose()
        centralIpc = null
        appUpdate?.stop()
      }
    }
  ]
}

// "Atualizar agora" e o disparo do agendamento (appUpdate/updateInstaller.ts):
// fechamento ordenado, conferência de processos e o instalador silencioso.
let updateInstall: UpdateInstaller | null = null
function updateInstaller(): UpdateInstaller {
  updateInstall ??= new UpdateInstaller({
    log: updateLog,
    blockedBy: updateBlockedBy,
    pendingInstaller: () => appUpdateService().pendingInstaller(),
    pendingVersion: () => appUpdateService().snapshot().version,
    fileExists: (file) => existsSync(file),
    markInstalling: () => appUpdateService().markInstalling(),
    markReady: (error) => appUpdateService().markReady(error),
    // Durante o fechamento, trabalho novo é recusado com a mensagem da retenção.
    hold: () => appRestart?.holdForUpdate(() => undefined, scheduledTaskBusy),
    steps: updateShutdownSteps,
    // O próprio exe (auxiliares do Electron, MCP em ELECTRON_RUN_AS_NODE) sai com o app; o instalador cobre o resto dele.
    listProcesses: () => listInstallDirProcesses(installRootDir(), process.pid, process.execPath),
    killProcess: (pid) => killProcessTree(pid),
    rememberAttempt: (version) => writeInstallMarker(updateMarkerPath(), version),
    // O app.quit() que vem a seguir (do updater ou nosso) não pede flush nem segura a janela.
    markQuitReady: () => {
      // Modo serviço: o vigia não relança enquanto a versão nova não sobe (servico/modoServico.ts).
      if (modoServico.ligado()) modoServico.marcarTroca()
      quitRequested = true
      quitReady = true
      closeReady = true
      // A tela já entregou tudo (passo "flush da tela"): a janela some sem passar pelo
      // `beforeunload` do renderer, que cancelaria o app.quit() e deixaria o app vivo e
      // escondido (foi o que o ensaio mostrou). `destroy()` não dispara `close`.
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.destroy()
    },
    quitAndInstall: () => appUpdateService().quitAndInstall(),
    stillInstalling: () => appUpdateService().snapshot().phase === 'instalando',
    quitApp: () => app.quit(),
    flushLog: () => updateLog.flush(),
    // A troca rápida (7-Zip + PowerShell) só existe no Windows; no Linux vai direto ao .deb.
    ...(plataforma().trocaRapidaAtualizacao ? { prepareFastSwap, launchFastSwap } : {}),
    dryRun: devUpdateDryInstall(process.env, app.isPackaged)
  })
  return updateInstall
}

/** O outro motivo para a retenção esperar: tarefa agendada em execução. */
const scheduledTaskBusy = (): string | undefined =>
  tarefasServico()?.temAtiva() ? 'Uma tarefa agendada está em execução.' : undefined

/** "Atualizar quando os agentes terminarem": estado `agendada` + retenção no coordenador. */
function scheduleUpdateWhenIdle(): AppUpdateState {
  const service = appUpdateService()
  if (appRestart && service.markScheduled()) {
    appRestart.holdForUpdate(
      () => void runScheduledUpdate(),
      scheduledTaskBusy,
      // Quem segura mudou: a tela relê o estado (blockedBy) sem abrir o popover; o log diz quem é.
      (blockedBy) => {
        updateLog(blockedBy ? `agendamento esperando: ${blockedBy}` : 'agendamento: nada trabalhando, disparando a instalação')
        send(Channels.updateStateChanged, service.snapshot())
      }
    )
  }
  return service.snapshot()
}

/** O instante ocioso chegou: a mesma sequência do "Atualizar agora". */
async function runScheduledUpdate(): Promise<void> {
  // Uma instalação forçada já está fechando o app: o agendamento não tem mais o que fazer.
  if (updateInstaller().busy) return
  const result = await updateInstaller().installNow('agendamento')
  if (result.ok) return
  // Recusa passageira (um agente começou a trabalhar no meio): continua agendada.
  if (result.transient && appRestart?.rearmHold()) {
    updateLog(`agendamento mantido: ${result.message}`)
    return
  }
  appRestart?.releaseHold()
  appUpdateService().markReady(result.message)
}

function cancelScheduledUpdate(): AppUpdateState {
  appRestart?.releaseHold()
  const service = appUpdateService()
  if (service.snapshot().phase === 'agendada') service.markReady()
  return service.snapshot()
}

// Sincronização em paralelo com a nuvem: o app fica no banco local e o serviço
// mantém a nuvem igual, nos dois sentidos (persistence/cloudSync/).
const cloudSync = new CloudSync({
  bootstrap: () => storageLifecycle.bootstrapStore(),
  localDraft: async () => {
    const side = await storageLifecycle.activeSide()
    return side?.target === 'local' ? side.draft : null
  },
  installationId: () => storageLifecycle.status().installationId,
  appVersion: app.getVersion(),
  onStatus: (status) => send(Channels.storageCloudSyncChanged, status),
  emUso: () => mainWindow?.isFocused() ?? false,
  log: (line) => console.log(line)
})

// Restauração e troca local ↔ nuvem: a guarda do app_restart, a drenagem da tela e
// das filas antes da cópia e a ferramenta app_postgres_nuvem (storageSwitchWiring.ts).
const storageSwitch = createStorageSwitchWiring({
  lifecycle: storageLifecycle,
  backups: databaseBackups,
  appVersion: app.getVersion(),
  // Só trabalho de verdade segura a troca (workStatus), com o nome da conversa na recusa.
  guard: () => appRestart?.workStatus(conversationLabel) ?? null,
  flushRenderer: () => requestStorageFlush(),
  flushQueues: async () => {
    const [conversations, outbox] = await Promise.all([
      conversationQueue.flush(null, 60_000),
      outboxQueue.flush(60_000),
      telemetryQueue.flush(15_000),
      contextHistoryQueue.flush(15_000)
    ])
    return { conversations, outbox }
  },
  onlyRefusedLeft: () => conversationQueue.onlyRefusedLeft(),
  stopSessions: () => storageTransitionHooks.waitForIdleAgents(),
  // O {{secret:nome}} da ferramenta é resolvido no main e só vai para a conexão.
  readSecret: async (name) => {
    if (!secretVaultEnabled()) {
      throw new Error('o cofre de chaves está desligado (Configurações → Dados): ligue-o ou informe a senha de outro jeito.')
    }
    return readSecretForReveal(name)
  },
  send: (channel, payload) => send(channel, payload),
  relaunch: () => relaunchAfterStorageTransition(),
  log: (line) => authLog(line)
})

async function confirmStorageTransitionStopsAgents(direction: 'postgres' | 'sqlite'): Promise<boolean> {
  const count = sessions.size
  if (!count) return true
  const target = direction === 'postgres' ? 'PostgreSQL' : 'SQLite'
  const options: MessageBoxOptions = {
    type: 'warning',
    buttons: ['Parar agents e migrar', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: `Migrar para ${target}`,
    message: `${count === 1 ? 'Existe 1 agent em execução' : `Existem ${count} agents em execução`}.`,
    detail: `A migração para ${target} precisa interromper ${count === 1 ? 'esse agent' : 'esses agents'}. O histórico pendente será salvo antes da troca e o aplicativo reiniciará automaticamente.`
  }
  const result = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options)
  return result.response === 0
}

/** Heap colado no teto de 4 GB do V8 (não dá para subir): reinicia limpo, com o banco salvo, antes de o app cair. */
function relaunchAfterMemoryPressure(): void {
  if (!app.isPackaged || devDataDir() || quitRequested) return
  if (!allowAutoRestart(app.getPath('userData'))) {
    console.warn('[memoria] heap no teto, mas já houve reinícios demais nos últimos minutos: sem novo reinício')
    return
  }
  console.warn('[memoria] heap colado no teto: reiniciando o app antes de o V8 derrubá-lo')
  app.relaunch()
  app.quit()
  // Com o heap cheio o fechamento limpo pode não terminar: sai à força depois de um prazo.
  setTimeout(() => app.exit(0), 30_000).unref?.()
}

function relaunchAfterStorageTransition(): void {
  if (restartAfterStorageTransition) return
  restartAfterStorageTransition = true
  setTimeout(() => {
    // Instância isolada de teste (só sem empacotar): fecha sem relançar, e quem a
    // dirige abre de novo — um processo relançado sairia do controle do teste.
    if (!(devDataDir() && process.env['AGENT_CODE_DEV_NO_RELAUNCH'] === '1')) app.relaunch()
    app.quit()
  }, 300).unref?.()
}

function assertStorageWritable(allowTransitionFlush = false): void {
  const state = storageLifecycle.status().state
  // Agente novo/mensagem nova recusados na hora; a gravação da própria tela (a
  // drenagem antes da cópia) passa enquanto o banco em uso ainda aceita.
  if (!allowTransitionFlush && (state === 'switching-postgres' || state === 'restoring-postgres')) {
    throw new StorageError(
      'TRANSITION_IN_PROGRESS',
      state === 'switching-postgres'
        ? 'Troca de banco em andamento: tente de novo quando ela terminar (o app reinicia no fim).'
        : 'Restauração de backup em andamento: tente de novo quando ela terminar.'
    )
  }
  if (!storageLifecycle.canMutate()) {
    const status = storageLifecycle.status()
    throw new Error(status.error?.message ?? 'Persistência indisponível para gravação.')
  }
  if (!allowTransitionFlush && (state === 'activating-postgres' || state === 'deactivating-postgres')) {
    throw new StorageError('TRANSITION_IN_PROGRESS', 'A persistência está em transição.')
  }
}

/**
 * Sincronização completa do kit de skills no cache, pelo worker do app
 * (skills/skillSync.ts) — a mesma fila das sessões. Nunca rejeita: erro vai pro log.
 */
async function syncAppSkills(cacheDir: string, kits: SkillSyncTarget['kits']): Promise<void> {
  try {
    const result = await skillSync().syncAll({
      appRoot: app.getAppPath(),
      cacheDir,
      userHome: devUserHome() ?? homedir(),
      kits
    })
    for (const error of result.errors) console.error(`[skills] ${error}`)
  } catch (error) {
    console.error('[skills] sincronização falhou:', error)
  }
}

/** Suporte remoto a clientes: canais da tela e fim da sessão (suporteRemoto/canais.ts). */
let suporteCanais: CanaisDoSuporte | null = null

async function updateAppConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  validarPedidoDeControle(patch, process.platform, process.env.XDG_CURRENT_DESKTOP)
  if ('chromeControlEnabled' in patch && typeof patch.chromeControlEnabled !== 'boolean') {
    throw new TypeError('chromeControlEnabled deve ser booleano.')
  }
  // Depois da carga: antes dela `loadConfig()` é o padrão, e comparar a key
  // real com a vazia faria parecer que ela mudou.
  await ensureConfigLoaded()
  const before = loadConfig().typesafe
  const kitsBefore = activeSkillKits(loadConfig()).join()
  const next = await updateConfig(patch)
  // Kit de skills ligado/desligado: o menu "/" e as sessões novas veem na hora;
  // as abertas ressincronizam no próximo envio (agentSession).
  if (activeSkillKits(next).join() !== kitsBefore) {
    void syncAppSkills(getCacheInfo().dir, activeSkillKits(next))
  }
  // Chave nova salva ou Modo Automático religado: sai da pausa na hora.
  if (patch.typesafe && (next.typesafe.apiKey !== before.apiKey || (next.typesafe.enabled && !before.enabled))) {
    typeSafePause.reset()
  }
  if (patch.windowsControlEnabled !== undefined) {
    windowsControl.setEnabled(next.windowsControlEnabled)
    send(Channels.windowsControlChanged, next.windowsControlEnabled)
  }
  if (patch.chromeControlEnabled !== undefined) send(Channels.chromeControlChanged, next.chromeControlEnabled)
  return next
}

/** True if a path exists (used to avoid clobbering files in Downloads). */
async function fsExists(p: string): Promise<boolean> {
  try {
    await fsAccess(p)
    return true
  } catch {
    return false
  }
}

// Repo root at build time (electron.vite.config.ts `define`); absent under vitest.
declare const __AGENT_CODE_REPO__: string | undefined

// Root of the smartfone-remote project: sibling of out/ (dev), else the repo the
// installer was built from — resources/app does not carry it.
const REMOTE_ROOT = resolveRemoteRoot([
  join(import.meta.dirname, '../../smartfone-remote'),
  typeof __AGENT_CODE_REPO__ === 'string' ? join(__AGENT_CODE_REPO__, 'smartfone-remote') : undefined
])

// ---- "@" autocomplete: search project files/folders --------------------------

// MENTION_IGNORE (folders never worth walking) lives in ./projectFiles, shared with the file tree.

/** lowercase + strip accents, so "TÉST" matches "teste" (project filter rule). */
function foldText(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/** Rank a candidate against the folded query; -1 means "no match" (drop it). */
function mentionScore(q: string, name: string, relPath: string, isDir: boolean): number {
  const n = foldText(name)
  const p = foldText(relPath)
  let base: number
  if (n === q) base = 100
  else if (n.startsWith(q)) base = 80
  else if (n.includes(q)) base = 60
  else if (p.includes(q)) base = 30
  else return -1
  return base + (isDir ? 3 : 0) // nudge folders up a touch, as the user asked for both
}

/**
 * Walk the project tree breadth-first (shallow entries first) and return files
 * and folders whose name/path contains `query`, accent- and case-insensitive.
 * Capped in both hits and nodes scanned so each keystroke stays cheap. An empty
 * query lists the project's top level (folders first).
 */
async function searchProjectEntries(root: string, query: string): Promise<MentionHit[]> {
  const MAX_HITS = 30
  const MAX_SCAN = 20000
  const q = foldText(query.trim())

  // Empty query → just the project's top level (folders first), no recursion.
  if (!q) {
    let top: import('node:fs').Dirent[]
    try {
      top = await fsReaddir(root, { withFileTypes: true })
    } catch {
      return []
    }
    return top
      .filter((e) => !(e.isDirectory() && MENTION_IGNORE.has(e.name)))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .slice(0, MAX_HITS)
      .map((e) => ({ path: e.name, name: e.name, isDir: e.isDirectory() }))
  }

  type Hit = MentionHit & { score: number }
  const hits: Hit[] = []
  const queue: string[] = [''] // relative dirs still to visit ('' = root)
  let scanned = 0

  while (queue.length && scanned < MAX_SCAN) {
    const rel = queue.shift()!
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fsReaddir(join(root, rel), { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      if (scanned >= MAX_SCAN) break
      scanned++
      const isDir = e.isDirectory()
      if (isDir && MENTION_IGNORE.has(e.name)) continue
      const relPath = rel ? `${rel}/${e.name}` : e.name
      if (isDir) queue.push(relPath)
      const score = mentionScore(q, e.name, relPath, isDir)
      if (score >= 0) hits.push({ path: relPath, name: e.name, isDir, score })
    }
  }
  hits.sort(
    (a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path)
  )
  return hits.slice(0, MAX_HITS).map(({ path, name, isDir }) => ({ path, name, isDir }))
}

// ---- project map: the whole tree, for the "Projeto" graph view ----------------

/**
 * The project map's nodes: the N most RECENTLY MODIFIED files, plus every
 * folder needed to reach them.
 *
 * Showing the whole repo was the first version and it was the wrong picture —
 * hundreds of files nobody has touched in months, with the live work lost in
 * the middle. Sorting by mtime makes the map answer "what is moving in this
 * project", which is what it exists for. Anything the agent touches gets added
 * on the fly by the renderer even if it isn't in this list.
 *
 * The walk is still capped (MAX_SCAN) so a monorepo can't stall the main
 * process; `truncated` says the ranking only saw part of the repo.
 */
async function readProjectTree(root: string, keep: string[] = [], limit = 100): Promise<ProjectTree> {
  const MAX_SCAN = 8000
  const files: { path: string; name: string; mtimeMs: number }[] = []
  const queue: string[] = ['']
  let scanned = 0
  let truncated = false

  while (queue.length && scanned < MAX_SCAN) {
    const rel = queue.shift()!
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fsReaddir(join(root, rel), { withFileTypes: true })
    } catch {
      continue
    }
    const batch: Promise<void>[] = []
    for (const e of entries) {
      if (scanned >= MAX_SCAN) {
        truncated = true
        break
      }
      scanned++
      const isDir = e.isDirectory()
      // Dotfiles stay out: config noise on a map meant to show code.
      if (e.name.startsWith('.')) continue
      if (isDir && MENTION_IGNORE.has(e.name)) continue
      const relPath = rel ? `${rel}/${e.name}` : e.name
      if (isDir) {
        queue.push(relPath)
        continue
      }
      // stat per file is the price of ranking by mtime; fired in parallel per
      // directory so it's one round of I/O per folder, not one per file.
      batch.push(
        fsStat(join(root, relPath))
          .then((s) => {
            files.push({ path: relPath, name: e.name, mtimeMs: s.mtimeMs })
          })
          .catch(() => {
            /* vanished mid-scan — just leave it out */
          })
      )
    }
    await Promise.all(batch)
  }

  files.sort((a, b) => b.mtimeMs - a.mtimeMs)
  const top = files.slice(0, limit)

  // Every ancestor folder of a kept file has to come along, otherwise the node
  // is an orphan and the graph drops it (and the travel animation would have
  // no route to walk).
  const out = new Map<string, ProjectNode>()
  for (const f of top) {
    const parts = f.path.split('/')
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts.slice(0, i + 1).join('/')
      if (!out.has(p)) out.set(p, { path: p, name: parts[i], isDir: true })
    }
    out.set(f.path, { path: f.path, name: f.name, isDir: false, mtimeMs: f.mtimeMs })
  }

  // Which of the caller's current nodes are actually gone from disk (as opposed
  // to just having dropped out of the ranking).
  const missing: string[] = []
  await Promise.all(
    keep.map(async (rel) => {
      if (!rel) return
      try {
        await fsAccess(join(root, rel))
      } catch {
        missing.push(rel)
      }
    })
  )

  return { nodes: [...out.values()], truncated: truncated || files.length > limit, missing }
}

// ---- "/" autocomplete: list the agent's skills --------------------------------

/**
 * List the skills available to the agent: project-local entries, the active
 * cache skill store and user-level `~/.claude/skills`. Deduped by name
 * (project wins), sorted alphabetically.
 */
async function listAgentSkills(projectRoot: string): Promise<SkillInfo[]> {
  return discoverSkills(projectRoot).map(({ name, description }) => ({ name, description }))
}

/**
 * Mensagens que acabaram de chegar do celular, esperando o `agent:send` que
 * fecha o círculo. A marca é consumida uma vez só e casa pelo TEXTO — assim uma
 * mensagem digitada no PC na mesma conversa não rouba o carimbo de celular.
 */
const pendingRemote = new Map<string, { text: string; at: number }>()
/** A volta pelo renderer é imediata, MAS a mensagem pode ficar na fila enquanto o
 *  agente termina o turno anterior — por isso a janela é larga, e não de segundos.
 *  Passou disso, a marca é lixo e a origem cai para o padrão (PC). */
const REMOTE_MARK_TTL_MS = 30 * 60_000

function markRemoteInbound(convId: string, text: string): void {
  pendingRemote.set(convId, { text, at: Date.now() })
}

/** Consome a marca (uma vez) e diz de onde a mensagem partiu. */
function takeOrigin(convId: string, outgoing: string): MessageOrigin {
  const mark = pendingRemote.get(convId)
  if (!mark) return 'pc'
  pendingRemote.delete(convId)
  const fresh = Date.now() - mark.at < REMOTE_MARK_TTL_MS
  return fresh && outgoing === mark.text ? 'celular' : 'pc'
}

// MCP de entrada (contrato Forgia → Agent Code): 127.0.0.1:47110–47149. A tarefa
// dá a mesma volta de uma mensagem do celular — main → renderer (cria/abre a
// conversa e despacha pela fila) → `agent:send` — e o status sai do tee de
// eventos da sessão. Sobe no boot, sem depender de janela nem de login.
// Exportado só para o index.test.ts (registro de tarefas nos testes de agent:send).
export const mcpInbound = new McpInbound({
  version: app.getVersion(),
  conversationExists: async (convId) =>
    (await storageLifecycle.repository().loadConversations({ ids: [convId] })).some(
      (c) => c.id === convId && !c.deletedAt
    ),
  // Conversa do Agent Manager (Conversation.mode === 'planning'): destino recusado.
  conversationIsPlanning: async (convId) =>
    (await storageLifecycle.repository().loadConversations({ ids: [convId] })).some(
      (c) => c.id === convId && !c.deletedAt && c.payload.mode === 'planning'
    ),
  // Pastas de projeto com conversa neste PC (agent_code_projetos), sem as de sandbox.
  projects: async () => {
    const repo = storageLifecycle.repository()
    const porPasta = repo.countConversationsByFolder
      ? await repo.countConversationsByFolder()
      : await repo.countConversationsByProject()
    return porPasta.filter((p) => p.cwd && !isSandboxPath(p.cwd) && !isSandboxProjectPath(p.cwd))
  },
  repoOf: (cwd) => gitRepoOf(cwd),
  deliverToRenderer: (d) => send(Channels.mcpInbound, d),
  dropQueuedInRenderer: (convId, taskId) => send(Channels.mcpCancelQueued, { convId, taskId }),
  interruptInRenderer: (convId) => send(Channels.remoteInterrupt, { convId }),
  answerInRenderer: (convId, res) => send(Channels.remotePermissionResponse, { convId, res }),
  // A mesma lista do seletor da conversa (shared/selectableModels).
  models: {
    now: () => selectableModelIds({
      ollama: ollamaSelectable(loadConfig().ollama), codex: isCodexConnected(), deepseek: deepseekSelectable(loadConfig().deepseek),
      kimi: kimiSelectable(loadConfig().kimi)
    }),
    fresh: async () => {
      await ensureConfigLoaded()
      return selectableModelIds({
        ollama: ollamaSelectable(loadConfig().ollama),
        codex: (await codexStatus()).connected,
        deepseek: deepseekSelectable(loadConfig().deepseek),
        kimi: kimiSelectable(loadConfig().kimi)
      })
    }
  },
  log: (line) => console.log(line)
})

/**
 * Há conta Claude conectada? O login da máquina, ou (várias contas) qualquer
 * conta extra conectada — a conversa pode rodar noutra conta, então não se força
 * o login da conta 1 à toa. A resposta alimenta também o `GET /agent-code` do
 * MCP de entrada, que lê só a última leitura (o CLI leva segundos).
 */
async function refreshClaudeReady(): Promise<boolean> {
  const ready = (await isAuthenticated()) || (await extraClaudeAccountConnected())
  mcpInbound.setClaudeReady(ready)
  return ready
}

async function extraClaudeAccountConnected(): Promise<boolean> {
  await claudeAccounts.ensureLoaded()
  return (
    claudeAccounts.hasExtraAccounts() &&
    (await claudeAccounts.candidates()).some((account) => account.status === 'connected')
  )
}

// LAN bridge: phones POST commands here; we forward them to the renderer (which
// dispatches into the right conversation) and tee live agent events back over SSE.
// Identidade desta instalação perante o broker + o único celular pareado: por
// PC (userData), nunca na pasta de dados sincronizável.
const remotePairing = new RemotePairingStore(app.getPath('userData'))

// Cor FIXA de cada projeto (detectada uma vez, gravada no KV global pela identidade).
const projectColors = createProjectColorService({
  repository: () => storageLifecycle.repository(),
  projectId: async (cwd) => (await resolveProjectIdentity(cwd)).projectId,
  detect: (cwd) => detectProjectColor(cwd, decodeWithNativeImage),
  isSandbox: (cwd) => isSandboxPath(cwd) || isSandboxProjectPath(cwd)
})

const remote = new RemoteServer({
  onInbound: (convId, text, images, files, replyTo) => {
    // A mensagem do celular dá a volta pelo renderer (que a despacha na conversa
    // certa) e só então volta para cá no `agent:send`. Guardamos a marca aqui,
    // que é o único ponto que SABE que a origem é o celular.
    markRemoteInbound(convId, text)
    send(Channels.remoteInbound, { convId, text, images, files, ...(replyTo ? { replyTo } : {}) })
  },
  onInterrupt: (convId) => send(Channels.remoteInterrupt, { convId }),
  // Parar uma tarefa de fundo vai direto à sessão: não mexe em estado de tela.
  onStopTask: (convId, taskId) => stopBackgroundTask(sessions.get(convId), convId, taskId),
  onSetMode: (convId, mode, on) => send(Channels.remoteSetMode, { convId, mode, on }),
  onConversationAction: (action) => send(Channels.remoteConversationAction, action),
  createSandboxDir: sandboxCreateResult,
  loadPairedDevice: () => remotePairing.pairedDevice(),
  savePairedDevice: (device) => remotePairing.setPairedDevice(device),
  onSetSkipPerms: (on) => send(Channels.remoteSetSkipPerms, { on }),
  onSetModel: (convId, model, effort) => send(Channels.remoteSetModel, { convId, model, effort }),
  onRecoveryAction: (convId, action) => send(Channels.remoteRecoveryAction, { convId, action }),
  onPermissionResponse: (convId, res) => send(Channels.remotePermissionResponse, { convId, res }),
  // "Para onde vai?" respondido no celular: o renderer (App → useCentral.choose) entrega.
  onCentralChoose: ({ entryId, option }) => send(Channels.remoteCentralChoose, { entryId, option }),
  // O escritório 3D do celular baixa os mesmos modelos/animações que o renderer lê por IPC.
  officeAgentFile: (name) => readOfficeAgentFile(name, { packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() }),
  // `projectColors` no /api/state: só as cores já resolvidas; o resto é detectado em segundo plano.
  projectColors: (cwds) => projectColors.peek(cwds),
  // `tarefas` no /api/state: a bolinha e o selo do celular (o main é a fonte da verdade).
  tarefas: () => tarefasServico()?.vistas() ?? [],
  // `etapas` no /api/state: o placar do plano da conversa de handoff, do cache do main
  // (a lista de tarefas do agente nunca é o contador).
  etapasOf: (convId) => etapasCache.get(convId),
  // As mensagens para o celular saem daqui, não da tela: o instantâneo da fila de
  // gravação (o mais novo) e, para a conversa que não passou por ela, o banco.
  messageSource: {
    snapshot: (convId) => {
      const messages = conversationQueue.snapshot(convId)?.messages
      return Array.isArray(messages) ? messages : null
    },
    load: async (convId) => {
      if (!storageLifecycle.canMutate()) throw new Error('banco indisponível')
      return ((await storageLifecycle.repository().loadConversations({ ids: [convId] }))[0]?.payload.messages as unknown[] | undefined) ?? null
    }
  },
  search: (q) => requestRendererSearch(q),
  // Instância isolada com os ganchos de teste: só o loopback (sem aviso do firewall).
  host: () => (devDataDir() && process.env['AGENT_CODE_DEV_HOOKS'] === '1' ? '127.0.0.1' : '0.0.0.0'),
  // ...e uma faixa de portas própria, longe da ponte do app instalado.
  firstPort: () => (devDataDir() && process.env['AGENT_CODE_DEV_HOOKS'] === '1' ? 18765 : variantProfile().remotePort),
  // O mais novo da pasta dist (release com versão no nome ou o do "Gerar APK").
  apkPath: () => newestApk(join(REMOTE_ROOT, 'dist')),
  wwwDir: () => join(REMOTE_ROOT, 'www'),
  onClientsChanged: (info) => send(Channels.remoteClients, info),
  // Fixed pairing token, persisted in settings.json so phones stay paired.
  loadToken: () => loadConfig().remoteToken,
  saveToken: async (token) => {
    await updateConfig({ remoteToken: token })
  },
  // Voice runs on the PC with the local engines: the phone records/plays, we
  // transcribe (Parakeet) and synthesize (Kokoro, configured voice/speed).
  transcribe: (audioBase64, mimeType) => transcribeVoice(audioBase64, mimeType),
  // O celular transcreve no aparelho e corrige o texto com a mesma lista.
  vocabulary: () => (process.env.AGENT_CODE_VOICE_HOTWORDS === '0' ? [] : BUNDLED_VOCABULARY),
  tts: (text, opts) => speak(text, { treat: !opts?.treated }),
  ttsParts: (text) => speechParts(text),
  // POST /api/ipc: só os canais de REMOTE_IPC_INVOKE, com os mesmos handlers da tela.
  appIpc
})
forwardAppIpcEvent = (channel, payload) => remote.appIpcEvent(channel, payload)
// Planos no celular: toda mudança de planejamento (agente e vigia) vira `planning-changed` no SSE.
attachPlanningEvents(remote)

// Outbound relay to the VPS broker: lets a phone reach this PC from ANY network
// (not just the LAN) without opening a port or sharing a VPS password — routing is
// by the bridge's own token. Dials out only while the bridge is ON.
const relay = new RelayClient({
  brokerUrl: REMOTE_RELAY_WS,
  getToken: () => remote.info().token,
  getInstanceId: () => remotePairing.instanceId(),
  getPort: () => remote.info().port,
  onStatus: (connected, state) => remote.setRelayConnected(connected, state),
  log: (line) => console.log(`[remote] ${line}`)
})

/** Get (creating if needed) the browser dedicated to a conversation. */
function getBrowser(convId: string): BrowserController {
  let b = browsers.get(convId)
  if (!b) {
    b = new BrowserController(convId)
    browsers.set(convId, b)
  }
  return b
}

const DEV_SERVER_GONE_HTML = `<!doctype html><html lang="pt-BR"><body style="background:#1e1e1e;color:#eee;font:16px system-ui;padding:48px;max-width:640px">
<h2>O app reiniciou sem a tela de desenvolvimento</h2>
<p>Ele está rodando em modo de desenvolvimento (<code>npm run dev</code>) e reiniciou sozinho, por exemplo depois de trocar de banco. O servidor que entrega a tela fechou junto.</p>
<p>Seus dados estão salvos. Feche este app (⌘Q) e rode <code>npm run dev</code> de novo.</p>
</body></html>`

function createWindow(startMinimized = false): void {
  if (closeRequestTimer) clearInterval(closeRequestTimer)
  closeRequestTimer = null
  closeRequested = false
  closeReady = false
  windowCloseInFlight = false
  mainWindow = new BrowserWindow({
    // `--minimizado`: nasce escondida e aparece minimizada, sem pegar o foco.
    show: !startMinimized,
    width: 1500,
    height: 950,
    minWidth: 1000,
    minHeight: 640,
    backgroundColor: '#1f1e1d',
    title: 'Agent Code',
    icon: join(
      import.meta.dirname,
      '../../build',
      process.platform === 'win32' ? 'icon.ico' : 'icon.png'
    ),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#262624',
      symbolColor: '#e8e6e3',
      height: 52
    },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      // Enable Chromium's built-in PDF viewer so the file preview can render
      // PDFs in an <iframe>/<embed> (off by default).
      plugins: true,
      // Aba Preview: HTML local/URL num <webview> isolado (travado em
      // hardenPreviewWebviews logo abaixo: preload do seletor, partição própria).
      webviewTag: true,
      // Modo serviço: a fila, o envio e o celular rodam nesta tela, que fica escondida
      // com a estação bloqueada — o Chromium não pode desacelerá-la (servico/).
      backgroundThrottling: !modoServico.ligado()
    }
  })
  markDevWindow(mainWindow)
  hardenPreviewWebviews(
    mainWindow.webContents,
    join(import.meta.dirname, '../preload/previewInspector.cjs'),
    openUrlExternally
  )

  if (startMinimized) {
    const win = mainWindow
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return
      // Mostra sem ativar e minimiza: fica na barra de tarefas, sem pegar o foco.
      // (minimize() numa janela escondida só marca o estado — ela não aparece.)
      win.showInactive()
      win.minimize()
    })
  }
  // Recarregou (F5) ou o renderer morreu: até ele avisar de novo que está
  // pronto, as tarefas do MCP de entrada esperam no main em vez de se perder.
  watchRendererGone(mainWindow.webContents, () => mcpInbound.markRendererGone())
  // Renderer morto (Windows sem memória, travamento): a tela volta sozinha em vez
  // de ficar vazia, e o motivo vai para logs/tela.log (rendererRecovery.ts).
  rendererRecovery?.dispose()
  rendererRecovery = watchRendererRecovery(mainWindow, {
    isClosing: () => closeRequested || quitRequested,
    onDownWhileClosing: () => void completeWindowClose()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Mockup .html local: navegador padrão, mesmo com .html associado ao VS Code.
    void openUrlExternally(url)
    return { action: 'deny' }
  })
  // O app nunca navega para fora de si (F5 é reload, não navegação). Defesa em
  // profundidade do HTML do agente na TV (o iframe já é sandbox sem top-navigation).
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const key = input.key.toLowerCase()
    const reload = input.type === 'keyDown' && (key === 'f5' || (input.control && key === 'r'))
    if (!reload) return
    event.preventDefault()
    send(Channels.appReloadRequested, null)
  })

  // Grant microphone access for the voice dictation (getUserMedia). Electron denies
  // media by default with no handler; we allow only 'media' from our own renderer.
  // Both handlers are needed: the async request prompt AND the sync check that
  // getUserMedia consults first.
  const sess = mainWindow.webContents.session
  // 'clipboard-sanitized-write': os botões "Copiar" (navigator.clipboard.writeText)
  // eram negados por este handler — só escrita de texto, leitura continua bloqueada.
  const allowed = (permission: string): boolean => permission === 'media' || permission === 'clipboard-sanitized-write'
  sess.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowed(permission))
  })
  sess.setPermissionCheckHandler((_wc, permission) => allowed(permission))

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    // Em `npm run dev` a tela vem do servidor do Vite, que fecha junto com o app.
    // Se o app reiniciou sozinho (ex.: troca de banco), o servidor não existe mais:
    // em vez de janela vazia, diz o que fazer.
    const win = mainWindow
    win.loadURL(devUrl).catch(() => {
      if (!win.isDestroyed()) void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(DEV_SERVER_GONE_HTML)}`)
    })
  } else {
    // Atribuição dos quadros longos no detector de travadas (file:// é origem opaca).
    const rendererIndex = join(import.meta.dirname, '../renderer/index.html')
    installJsProfilingPolicy(sess, rendererIndexMatcher(rendererIndex))
    void mainWindow.loadFile(rendererIndex)
  }

  mainWindow.on('close', (event) => {
    if (closeReady) return
    event.preventDefault()
    // Modo serviço: o X só esconde; o "Sair" da bandeja fecha de verdade.
    if (decidirFechamento(modoServico.ligado(), quitRequested) === 'esconder') {
      mainWindow?.hide()
      avisarJanelaEscondida()
      return
    }
    requestRendererCloseFlush()
  })

  // Voltou ao app (talvez depois de commitar no terminal): o vigia do git olha já.
  mainWindow.on('focus', () => {
    void poCommitWatch.check()
    cloudSync.emFoco()
  })

  mainWindow.on('closed', () => {
    // A janela escondida de captura não pode segurar o app aberto.
    officeMockup?.release()
    if (closeRequestTimer) clearInterval(closeRequestTimer)
    closeRequestTimer = null
    rendererRecovery?.dispose()
    rendererRecovery = null
    mainWindow = null
    closeRequested = false
    closeReady = false
    windowCloseInFlight = false
  })
}

/**
 * Cronômetro de cada etapa da abertura, no mesmo arquivo de diagnóstico.
 * Com o banco autoritativo num PostgreSQL remoto, "o app demora a abrir" é uma
 * pergunta sobre QUAL etapa demorou — e sem isto não há como responder.
 */
function bootStage<T>(name: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now()
  return run().then(
    (value) => {
      authLog(`boot ${name}: ${Date.now() - started}ms`)
      return value
    },
    (error: unknown) => {
      authLog(`boot ${name}: ${Date.now() - started}ms (falhou)`)
      throw error
    }
  )
}

// TEMP login diagnostics → logs/auth-debug.log in the local (non-synced) root
// (removed once the OAuth flow is confirmed end-to-end).
function authLog(line: string): void {
  try {
    const logsDir = join(getCacheInfo().localDir, 'logs')
    mkdirSync(logsDir, { recursive: true })
    appendFileSync(join(logsDir, 'auth-debug.log'), `[${new Date().toISOString()}] ${line}\n`)
  } catch {
    /* best-effort */
  }
}

function logLeftoverRelocation({ moved, failed }: LeftoverRelocation): void {
  if (moved.length) console.log(`[storage] movido da pasta sincronizada para a local: ${moved.join(', ')}`)
  if (failed.length) console.warn(`[storage] ficou na pasta sincronizada (nova tentativa na próxima abertura): ${failed.join(', ')}`)
}

// Exportado só para main/index.test.ts invocar isoladamente sem passar por
// `app.whenReady()` (que dispara o boot inteiro do app).
export function registerIpc(): void {
  ipcMain.handle(Channels.storageStatusGet, () => storageLifecycle.status())
  ipcMain.handle(Channels.storagePostgresSettingsGet, () => storageLifecycle.postgresSettings())
  ipcMain.handle(Channels.storagePostgresTest, (_event, draft: PostgresConnectionDraft) =>
    storageLifecycle.testPostgres(draft)
  )
  // Monitor de memórias (D73): cada seleção vai à tela ao vivo; o histórico e os registros dos testes.
  const pastaLocal = getCacheInfo()?.localDir // ausente nos testes do registerIpc
  if (pastaLocal) gravarHistoricoEm(join(pastaLocal, 'monitor-memorias.jsonl'))
  monitorMemorias.ouvir((e) => send(Channels.monitorMemoriasEvento, e))
  aoSkillado((e) => send(Channels.skilladoEvento, e))
  ipcMain.handle(Channels.skilladoFixar, (_e, convId: unknown, nome: unknown) => {
    if (typeof convId !== 'string' || typeof nome !== 'string' || convId.length > 200 || nome.length > 200) return false
    return skilladoDaConversa(convId)?.fixar(nome) ?? false
  })
  ipcMain.on(Channels.decisoesRotulo, (_e, raw: unknown) => {
    const r = raw as { tipo?: unknown; memoria?: unknown; convId?: unknown } | null
    if (r?.tipo !== 'rotulo.memoria-aberta' || typeof r.memoria !== 'string' || r.memoria.length > 400) return
    registrarDecisao({ tipo: 'rotulo.memoria-aberta', ...(typeof r.convId === 'string' && r.convId.length <= 200 ? { convId: r.convId } : {}), dados: { memoria: r.memoria } })
  })
  ipcMain.handle(Channels.skilladoUltimo, (_e, convId: unknown) => (typeof convId === 'string' ? (skilladoDaConversa(convId)?.ultimo() ?? null) : null))
  ipcMain.handle(Channels.monitorMemoriasHistorico, (_e, convId?: unknown) =>
    // Com a conversa: as buscas dela, do disco (não só as 100 últimas de todas). Valida a entrada.
    typeof convId === 'string' && convId.length > 0 && convId.length <= 200 ? monitorMemorias.historicoDaConversa(convId) : monitorMemorias.historico()
  )
  const grafoAtual = async (): Promise<Awaited<ReturnType<typeof grafoDoMonitorPara>> | null> => {
    const dir = getCacheInfo().memoriesDir
    return dir ? grafoDoMonitorPara(dir) : null
  }
  ipcMain.handle(Channels.monitorMemoriasGrafo, grafoAtual)
  // Painel do Monitor (4.4): tempos da escolha (registro de uso) e da resposta (turn-timing do sessions.log).
  const resumoAtual = async (): Promise<ReturnType<typeof resumoDoUso>> =>
    resumoDoUso(await fsReadFile(arquivoUso(), 'utf8').catch(() => ''), await fsReadFile(join(app.getPath('userData'), 'logs', 'sessions.log'), 'utf8').catch(() => ''))
  ipcMain.handle(Channels.monitorMemoriasResumo, resumoAtual)
  // O Monitor no navegador do PC (4.1): mesmas fontes da tela do app, servidor só em 127.0.0.1 com chave.
  const monitorWeb = new MonitorWeb({
    pastaPagina: () => join(__dirname, '../renderer'),
    historico: () => monitorMemorias.historico(),
    grafo: grafoAtual,
    resumo: resumoAtual,
    ouvir: (cb) => monitorMemorias.ouvir(cb)
  })
  app.on('will-quit', () => monitorWeb.fechar())
  ipcMain.handle(Channels.monitorMemoriasNavegador, async () => {
    await shell.openExternal(await monitorWeb.link())
  })
  ipcMain.handle(Channels.monitorMemoriasAbrirRegistro, async () => {
    const res = await dialog.showOpenDialog(mainWindow!, { title: 'Abrir registro de teste da árvore', filters: [{ name: 'Registro (JSON)', extensions: ['json'] }], properties: ['openFile'] })
    if (res.canceled || !res.filePaths[0]) return null
    return lerRegistroTeste(await fsReadFile(res.filePaths[0], 'utf8'))
  })
  ipcMain.handle(Channels.storagePostgresSave, (_event, draft: PostgresConnectionDraft) =>
    storageLifecycle.savePostgres(draft)
  )
  ipcMain.handle(Channels.storagePostgresActivate, async (_event, draft: PostgresConnectionDraft) => {
    if (!(await confirmStorageTransitionStopsAgents('postgres'))) return false
    await storageLifecycle.activatePostgres(draft, storageTransitionHooks)
    relaunchAfterStorageTransition()
    return true
  })
  ipcMain.handle(Channels.storagePostgresDeactivate, async () => {
    if (!(await confirmStorageTransitionStopsAgents('sqlite'))) return false
    await storageLifecycle.deactivatePostgres(storageTransitionHooks)
    relaunchAfterStorageTransition()
    return true
  })
  ipcMain.handle(Channels.storageRetry, (_event, draft?: PostgresConnectionDraft) =>
    storageLifecycle.retryPostgres(draft)
  )
  ipcMain.handle(Channels.storagePostgresPasswordClear, () => storageLifecycle.clearPostgresPassword())
  ipcMain.handle(Channels.conversationOrigins, async (_event, ids: unknown) => {
    if (!Array.isArray(ids) || ids.length > 10_000 || !ids.every((id) => typeof id === 'string')) throw new TypeError('Valor inválido.')
    const nuvem = cloudSync.snapshot().ligado || (await storageLifecycle.activeSide())?.target === 'cloud'
    return nuvem ? ((await storageLifecycle.repository().conversationOrigins?.(ids)) ?? {}) : null
  })
  ipcMain.handle(Channels.storageCloudSyncGet, () => cloudSync.snapshot())
  ipcMain.handle(Channels.storageCloudSyncSet, (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new TypeError('Valor inválido.')
    return cloudSync.setEnabled(on)
  })
  ipcMain.handle(Channels.storageCloudSyncNow, async () => {
    await cloudSync.runNow()
    return cloudSync.snapshot()
  })
  registerDatabaseBackupIpc({
    ipcMain,
    backups: databaseBackups,
    switchDeps: storageSwitch.switchDeps,
    relaunch: () => relaunchAfterStorageTransition()
  })
  ipcMain.handle(Channels.storageFlushReady, (_event, requestId: string, error?: string) => {
    const pending = pendingStorageFlushes.get(requestId)
    if (!pending) return
    pendingStorageFlushes.delete(requestId)
    clearTimeout(pending.timer)
    if (error) pending.reject(new Error(error))
    else pending.resolve()
  })
  ipcMain.handle(Channels.appGetVersion, () => app.getVersion())
  ipcMain.handle(Channels.appGetName, () => (isHomol() ? 'Agent Code Homol' : 'Agent Code'))
  // Atualização automática (appUpdate/appUpdateService.ts): o estado e o "Verificar agora".
  ipcMain.handle(Channels.updateStateGet, () => appUpdateService().snapshot())
  ipcMain.handle(Channels.updateCheckNow, () => appUpdateService().checkNow())
  ipcMain.handle(Channels.updateInstallNow, (_e, opts: unknown) =>
    updateInstaller().installNow('botão', { force: !!opts && typeof opts === 'object' && (opts as { force?: unknown }).force === true })
  )
  ipcMain.handle(Channels.updateScheduleWhenIdle, () => scheduleUpdateWhenIdle())
  ipcMain.handle(Channels.updateCancelSchedule, () => cancelScheduledUpdate())
  // Detector de travadas: lote do renderer, validado e gravado em fila (freezeLog.ts).
  ipcMain.handle(Channels.perfLogFreezes, (_e, batch: unknown) => logFreezes(batch))
  // Arquivos 3D dos agentes do Escritório (resources/office-agents): bytes por IPC, o file:// não serve ao GLTFLoader.
  ipcMain.handle(Channels.officeAgentFile, (_e, name: unknown) =>
    readOfficeAgentFile(name,{ packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
  )
  // App configuration (Settings screen).
  ipcMain.handle(Channels.configGet, async () => {
    // Sem isto, uma chamada logo após o boot (a UI monta assim que o storage
    // fica pronto, mas a config em si só termina de carregar depois) via o
    // fallback e devolvia interruptores "desligados" mesmo já ativados. Não
    // depende do banco: a config mora no SQLite local (localKvStore.ts).
    await ensureConfigLoaded()
    return loadConfig()
  })
  // Modo sandbox e "Conectar conta" (lógica em sandbox.ts / providerStatus.ts).
  ipcMain.handle(Channels.sandboxInfo, () => ({ root: sandboxRoot() }))
  ipcMain.handle(Channels.sandboxCreate, () => sandboxCreateResult())
  const providersChanged = registerProviderStatusIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    send,
    channels: { status: Channels.providersStatus, changed: Channels.providersChanged },
    deps: {
      // Só desconexão comprovada (ou sessão expirada) desliga o Claude no card.
      claude: () => claudeConnectedForCard({ probe: () => claudeAuthProbe(), extraConnected: extraClaudeAccountConnected }),
      gpt: async () => (await codexStatus()).connected,
      ollama: () => ollamaSelectable(loadConfig().ollama),
      deepseek: () => deepseekSelectable(loadConfig().deepseek),
      kimi: () => isKimiConnected(loadConfig().kimi)
    }
  })
  // Testar conexão do Kimi: a chave digitada vai só no cabeçalho do pedido ao Kimi.
  ipcMain.handle(Channels.kimiTestConnection, (_e, apiKey: unknown) =>
    testKimiConnection(typeof apiKey === 'string' ? apiKey : '', { appVersion: app.getVersion() })
  )
  // Uso da assinatura do Kimi para a bolinha: a chave fica no main.
  ipcMain.handle(Channels.kimiUsage, () => {
    const k = loadConfig().kimi
    return fetchKimiUsage(k.apiKey, k.region, { appVersion: app.getVersion() })
  })
  // Saldo DeepSeek para o badge: a chave fica no main, o renderer só vê o número.
  ipcMain.handle(Channels.deepseekBalance, async () => {
    await ensureConfigLoaded()
    const cfg = loadConfig().deepseek
    return cfg?.enabled ? fetchDeepSeekBalance(cfg.apiKey ?? '') : null
  })
  // Turno com erro de autenticação (ou o login/turno que o desfaz) reavalia o card.
  claudeAuthExpiry.onChange(providersChanged)
  // Config, Windows e Chrome: só o SQLite local — salvam com o banco fora do ar.
  ipcMain.handle(Channels.configSet, async (_e, patch: Partial<AppConfig>) => {
    // Os ajustes do suporte remoto só mudam pelos canais `suporte:*`, que validam.
    const result = await updateAppConfig(patchSemSuporte(patch))
    if (patch && ('ollama' in patch || 'deepseek' in patch || 'kimi' in patch)) providersChanged()
    return result
  })
  ipcMain.handle(Channels.typesafeIsConfigured, () => typeSafeConfigured())
  ipcMain.handle(Channels.typesafePauseStatus, () => typeSafePause.status())
  // Aviso único ao ENTRAR na pausa; o renderer mostra o toast amarelo.
  typeSafePause.setOnPause((status) => send(Channels.typesafePaused, status))
  ipcMain.handle(Channels.appCloseReady, () => completeWindowClose())

  ipcMain.handle(Channels.appReloadReady, () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.webContents.reload()
  })
  ipcMain.handle(Channels.windowsControlSetEnabled, async (_e, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new TypeError('enabled deve ser booleano.')
    await updateAppConfig({ windowsControlEnabled: enabled })
  })
  ipcMain.handle(Channels.chromeControlSetEnabled, async (_e, enabled: boolean) => {
    if (typeof enabled !== 'boolean') throw new TypeError('enabled deve ser booleano.')
    await updateAppConfig({ chromeControlEnabled: enabled })
  })
  ipcMain.handle(Channels.chromeBridgeStatus, () => chromeBridgeStatus())
  ipcMain.handle(Channels.chromeExtensionInstall, (_e, open?: unknown) => openChromeInstall(open !== false))

  // Chat voice (dictation + read-aloud) on this machine — see voiceService.ts.
  // Model downloads stream as speechSetupProgress to the asking window.
  registerVoiceIpc(ipcMain)
  // Suporte remoto a clientes: registro local das chamadas e os canais da tela.
  definirArquivoDoRegistro(join(app.getPath('userData'), 'logs', 'suporte-remoto.jsonl'))
  suporteCanais = registrarCanaisDoSuporte({ ipcMain, enviar: send, salvar: updateAppConfig, carregar: ensureConfigLoaded })
  // Modo serviço: canais da tela, ícone na bandeja (com o "Sair…") e a conferência
  // do vigia na abertura — a checagem depois de reiniciar (servico/).
  // Pela ponte do celular (appIpc): estado e desligar também chegam pelo telefone.
  registrarCanaisServico({ ipcMain: appIpc, modo: modoServico, enviar: send, sair: () => app.quit() })
  controlarBandeja(modoServico, {
    icone: join(import.meta.dirname, '../../build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    abrir: revealMainWindow,
    pedirSair: () => {
      revealMainWindow()
      send(Channels.servicoSairPedido, null)
    }
  })
  modoServico.onMudou(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setBackgroundThrottling(!modoServico.ligado())
  })
  void modoServico.iniciar()
  // Linux: acesso de administrador sem senha (polkit) e chaveiro (adminRun/canaisLinux.ts).
  registrarCanaisLinux({
    ipcMain,
    linux: plataforma().elevacao === 'polkit',
    admin: linuxAdminDeps,
    // Com o modo serviço ligado, fora do chaveiro é escolha (o aviso é o do modo).
    chaveiroSemCifra: () => !segredosForaDoChaveiro() && !hasRealEncryption({
      isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
      encryptString: (plain) => safeStorage.encryptString(plain),
      decryptString: (encrypted) => safeStorage.decryptString(encrypted),
      storageBackend: () => safeStorage.getSelectedStorageBackend()
    }),
    enviar: send
  })
  // Settings: install each voice model / the Android toolchain ahead of time.
  registerVoiceComponentIpc(ipcMain)
  registerPonytailIpc(ipcMain, { pastas: pastasDoPonytail, rodar: rodarCliEmbutido })
  registerAndroidToolchainIpc(ipcMain)
  // Claude Code auth: status + the one-click OAuth login (no typed /login).
  ipcMain.handle(Channels.authStatus, async () => ({ authenticated: await refreshClaudeReady() }))
  ipcMain.handle(Channels.authLoginCancel, () => ({ ok: cancelClaudeLogin() }))
  // Página "Código de autenticação": o código colado vai ao CLI (validado lá).
  ipcMain.handle(Channels.authLoginCode, (_e, code: unknown) => submitClaudeLoginCode(code))
  ipcMain.handle(Channels.authLoginState, () => claudeLoginState())
  onClaudeLoginState((state) => send(Channels.authLoginState, state))
  ipcMain.handle(Channels.authLogin, async () => {
    authLog('=== auth:login start ===')
    // The FIRST login opens the user's own SYSTEM browser (product decision) — not
    // the agent's Chrome window. The CLI opens it and runs a loopback to capture the code.
    const ok = await runClaudeLogin(authLog)
    authLog(`=== auth:login done: authenticated=${ok} ===`)
    if (ok) claudeAuthExpiry.clear()
    providersChanged()
    return { ok }
  })
  // Observadores (Memorista, PO, título, curador) rodam na conta Claude
  // da conversa que acompanham; estourada, seguem para a próxima com folga.
  setClaudeObserverAccounts({
    pick: (convId, model, exclude) => observerAccountFor(convId, model, exclude),
    markExhausted: markAccountExhausted
  })
  // Contas Claude: o login de cada conta usa o mesmo navegador do sistema.
  configureAccountLogin({
    log: authLog,
    onLogin: providersChanged
  })
  registerClaudeAccountsIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    registry: claudeAccounts,
    usage: async (force, accountId) =>
      accountId ? [await queryAccountUsage(accountId, { force })] : queryAllAccountsUsage({ force }),
    // A conversa da conta removida volta à regra de conversa nova no próximo início.
    onRemoved: (id) => {
      for (const convId of sessions.keys()) if (conversationAccount(convId) === id) forgetConversationAccount(convId)
    },
    useForConversation: (convId, accountId, continueTask) =>
      sessions.get(convId)?.useAccount(accountId, continueTask) ?? null
  })
  ipcMain.handle(Channels.authLogout, async () => {
    assertStorageWritable()
    const status = await logoutClaude()
    authLog(`=== auth:logout: loggedIn=${status.loggedIn} authMethod=${status.authMethod} ===`)
    providersChanged()
    return status
  })

  // OpenAI Codex auth: same one-click OAuth pattern as Claude above, but
  // against the ChatGPT subscription login instead of an Anthropic account.
  ipcMain.handle(Channels.codexStatus, () => codexStatus())
  ipcMain.handle(Channels.codexLogin, async () => {
    assertStorageWritable()
    authLog('=== codex:login start ===')
    const openUrl = (url: string): void => {
      authLog(`opening system browser: ${url}`)
      void shell.openExternal(url)
    }
    const result = await runCodexLogin(openUrl, authLog)
    authLog(`=== codex:login done: ok=${result.ok} message=${result.message ?? ''} ===`)
    providersChanged()
    return result
  })
  ipcMain.handle(Channels.codexLogout, async () => {
    assertStorageWritable()
    await codexLogout()
    authLog('=== codex:logout ===')
    providersChanged()
  })

  // Cache folder: where the SQLite db (config/token/conversations) + .md memories live.
  ipcMain.handle(Channels.cacheGetInfo, () => getCacheInfo())
  // Pasta das memórias escolhida pelo usuário (Backup e dados); vale ao reabrir o app.
  ipcMain.handle(Channels.pastaMemorias, async (_e, acao: unknown, alvo?: unknown): Promise<{ ok: boolean; message: string; pasta?: string; memorias?: number }> => {
    if (acao === 'procurar') {
      // Só procura quando a pasta atual não tem memórias ou a escolhida sumiu.
      const info = getCacheInfo()
      const salva = kvGet(MEMORIES_DIR_KEY)
      const sumiu = salva !== null && salva !== 'null' && !info.memoriesDirChosen
      if (!sumiu && (await contarMemorias(info.memoriesDir)) > 0) return { ok: false, message: '' }
      const casa = app.getPath('home')
      const discos = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`).filter((d) => existsSync(d))
      const extras = [join(casa, 'Documents', 'agent-code', 'memories'), ...(info.legacyDir ? [join(info.legacyDir, 'memories')] : [])]
      const [melhor] = await procurarPastasDeMemorias([casa, ...discos], info.memoriesDir, extras)
      if (!melhor) return { ok: false, message: '' }
      sugestoesPastaMemorias.add(melhor.pasta)
      const comeco = sumiu ? 'A pasta de memórias que você escolheu não foi encontrada.' : 'A pasta de memórias está vazia.'
      return { ok: true, message: `${comeco} Achamos ${melhor.memorias} memórias em outra pasta deste computador.`, pasta: melhor.pasta, memorias: melhor.memorias }
    }
    if (acao === 'usar') {
      // Só aceita uma pasta que a própria busca sugeriu.
      if (typeof alvo !== 'string' || !sugestoesPastaMemorias.has(alvo)) return { ok: false, message: 'Pasta inválida.' }
      kvSet(MEMORIES_DIR_KEY, JSON.stringify(alvo))
      return { ok: true, message: `Reabra o app para usar as memórias de ${alvo}.`, pasta: alvo }
    }
    if (acao === 'padrao') {
      kvSet(MEMORIES_DIR_KEY, 'null')
      return { ok: true, message: 'Ao reabrir o app, as memórias voltam para a pasta de dados.', pasta: join(getCacheInfo().dir, 'memories') }
    }
    if (acao !== 'escolher') return { ok: false, message: 'Pedido inválido.' }
    const res = await dialog.showOpenDialog(mainWindow!, { title: 'Pasta das memórias', properties: ['openDirectory', 'createDirectory'] })
    const escolhida = res.canceled ? null : res.filePaths[0]
    if (!escolhida) return { ok: false, message: '' }
    const motivo = motivoPastaInvalida(escolhida)
    if (motivo) return { ok: false, message: motivo }
    kvSet(MEMORIES_DIR_KEY, JSON.stringify(escolhida))
    const pasta = pastaDasMemorias(escolhida)
    return { ok: true, message: `Reabra o app para as memórias passarem a ficar em ${pasta}.`, pasta }
  })
  // Names and dates only. The value never crosses to the renderer: the model
  // gets it through the vault tool, the settings screen never displays it.
  ipcMain.handle(Channels.secretVaultList, async (): Promise<SecretVaultItem[]> =>
    (await listSecretMetadata()).map((item) => ({
      name: item.name,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    }))
  )
  ipcMain.handle(Channels.secretVaultDelete, (_e, name: string) => deleteSecret(name))
  registerGitIpc({ ipcMain })
  const gitNetworkIpc = registerGitNetworkIpc({
    ipcMain,
    network: createGitNetwork({ auth: () => loadGithubAuth(), busy: (root) => isGitProjectBusy(root, sessions.values()) }),
    busy: (root) => isGitProjectBusy(root, sessions.values()),
    paused: () => !mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized(),
    changed: (cwd) => send(GitNetworkChannels.changed, cwd)
  })
  app.on('will-quit', () => gitNetworkIpc.dispose())
  // Tarefas com worktree (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md).
  const gitNet = createGitNetwork({ auth: () => loadGithubAuth(), busy: (root) => isGitProjectBusy(root, sessions.values()) })
  const githubId = () => loadGithubAuth().then((a) => (a ? { login: a.login, id: a.id } : null))
  registerWorktreeIpc({
    ipcMain,
    projetoConhecido: (projeto) => { try { return statSync(projeto).isDirectory() } catch { return false } },
    criar: (projeto, nome, base) => criarWorktree(projeto, nome, base),
    remover: (t, projeto, opts) => removerWorktree(t, projeto, opts),
    juntar: async (t, projeto) => juntarNaMain(t, projeto, undefined, await githubId()),
    projetoOcupado: (projeto) => isGitProjectBusy(projeto, sessions.values()).catch(() => true),
    push: (pasta) => gitNet.push(pasta),
    origem: (projeto) => readOrigin(projeto, runGit).then((o) => o?.url ?? null).catch(() => null),
    token: () => loadGithubAuth().then((a) => a?.token ?? null),
    abrirPr: (dono, repo, t, corpo, token) => abrirPr(dono, repo, t, corpo, token),
    estadoPr: (dono, repo, numero, token) => estadoDoPr(dono, repo, numero, token),
    issues: (dono, repo, token) => issuesAbertas(dono, repo, token)
  })
  registerGithubIpc({ ipcMain, login: createGithubLogin(send) })
  wireGithubRepos(ipcMain, send, () => mainWindow)
  registerBackupPasswordIpc({
    ipcMain,
    channels: {
      status: Channels.backupPasswordStatus,
      set: Channels.backupPasswordSet,
      change: Channels.backupPasswordChange,
      remove: Channels.backupPasswordRemove
    }
  })
  registerBackupIpc({
    ipcMain,
    channels: {
      status: Channels.backupStatus,
      runNow: Channels.backupRunNow,
      chooseDestination: Channels.backupChooseDestination,
      snooze: Channels.backupSnooze,
      list: Channels.backupList,
      delete: Channels.backupDelete,
      welcome: Channels.backupWelcome,
      welcomeDone: Channels.backupWelcomeDone,
      pendingDismiss: Channels.backupPendingDismiss
    },
    service: backupService,
    pickFolder: async () => {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: 'Escolha a pasta dos backups (de preferência dentro do OneDrive ou do Google Drive)',
        properties: ['openDirectory', 'createDirectory']
      })
      return res.canceled ? null : (res.filePaths[0] ?? null)
    },
    log: (line) => authLog(line)
  })
  // Restaurar um backup (backup/restore): o usuário aponta o arquivo ou a pasta.
  const restoreWiring = {
    appVersion: app.getVersion(),
    dataDir: () => getCacheInfo().dir,
    localDir: () => getCacheInfo().localDir,
    userDataDir: () => app.getPath('userData'),
    binDir: () => postgresPaths().binDir,
    lifecycle: storageLifecycle,
    switchDeps: storageSwitch.switchDeps,
    service: backupService,
    encrypt: (text: string) => {
      try {
        return safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text).toString('base64') : null
      } catch {
        return null
      }
    },
    // Um instante para a resposta chegar à tela antes de fechar.
    relaunch: () => relaunchAfterStorageTransition(),
    afterRestore: async () => undefined,
    log: (line: string) => authLog(line)
  }
  registerBackupRestoreIpc({
    ipcMain,
    channels: { pickFiles: Channels.backupPickFiles, inspect: Channels.backupInspect, restore: Channels.backupRestore },
    pickPaths: async (kind) => {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: kind === 'pasta' ? 'Escolha a pasta onde estão os backups' : 'Escolha o arquivo de backup (ou os dois do mesmo dia)',
        properties: kind === 'pasta' ? ['openDirectory'] : ['openFile', 'multiSelections'],
        ...(kind === 'arquivo' ? { filters: [{ name: 'Backup do Agent Code', extensions: ['zip', 'acenc'] }] } : {})
      })
      return res.canceled ? null : res.filePaths
    },
    withRestoreDeps: (work) => withRestoreDeps(restoreWiring, work),
    inspectDeps: () => ({ workDir: restoreWorkDir, backupKey }),
    log: (line) => authLog(line)
  })
  ipcMain.handle(Channels.secretVaultPassphraseStatus, () => vaultPassphraseStatus())
  ipcMain.handle(Channels.secretVaultSetPassphrase, (_e, passphrase: unknown) =>
    typeof passphrase === 'string' ? setVaultPassphrase(passphrase) : { ok: false, error: 'Frase-senha inválida.' }
  )
  // Importar conversas do Agent Code original — manual e automática (só na Homol; a origem
  // é lida numa cópia). Ver importar/importacaoApp.ts.
  stopImportacao = iniciarImportacao({
    handle: (canal, fn) => ipcMain.handle(canal, fn),
    disponivel: () => isHomol(),
    binDir: () => postgresPaths().binDir,
    tmpDir: () => app.getPath('temp'),
    dadosDir: () => app.getPath('userData'),
    repositorio: () => storageLifecycle.repository(),
    // Agente trabalhando ou tarefa agendada rodando: a importação espera (P47).
    ocupado: () => updateBlockedBy() !== null,
    memoria: () => memoryService(),
    sanitize: async (input) => (await sanitizeProposal(input, { vault: secretSink() })).input,
    log: (line) => console.log(line)
  })
  ipcMain.handle(Channels.memoryConflicts, async (): Promise<MemoryConflictItem[]> => {
    const service = memoryService()
    if (!service) return []
    const proposals = await service.listProposals({ status: ['conflict', 'rejected'], limit: 200 })
    return proposals.map((item) => ({
      id: item.id,
      op: item.op,
      relPath: item.relPath,
      status: item.status as 'conflict' | 'rejected',
      reason: item.reason,
      proposedBy: item.proposedBy,
      updatedAt: item.updatedAt
    }))
  })
  // O painel de Memórias do Escritório: só leitura (memoryReadIpc.ts).
  registerMemoryReadIpc({ handle: (channel, handler) => ipcMain.handle(channel, handler), entries: () => memoryService()?.listEntries() ?? null })
  ipcMain.handle(Channels.memoryDiscardProposal, async (_e, id: string) => {
    const service = memoryService()
    if (!service) throw new StorageError('STORAGE_OFFLINE', 'Persistência autoritativa offline.', true)
    return service.discardProposal(id)
  })
  // Read-only window onto the task ledger. It degrades instead of throwing:
  // the panel is an observation surface, and a storage hiccup must not become
  // an error dialog on top of the chat.
  appIpc.handle(Channels.tasksBoard, async (_e, query?: TaskBoardQuery) => {
    try {
      return await buildTaskBoard(taskLedger(), query)
    } catch {
      return { available: false, items: [] }
    }
  })
  appIpc.handle(
    Channels.boardList,
    async (_e, query: { projectCwd: string; conversationId?: string; includeDismissed?: boolean }) => {
      // Sem repositório gravável o quadro não é "vazio", é indisponível — e a
      // tela precisa dessa diferença para explicar em vez de mentir.
      if (!storageLifecycle.canMutate()) return { available: false, items: [] }
      try {
        const items = await board.list(query?.projectCwd ?? '', {
          conversationId: query?.conversationId,
          includeDismissed: query?.includeDismissed
        })
        // `null` = não deu para ler (pasta do projeto fora do ar). Devolver
        // lista vazia aqui faria a tela dizer "nenhuma tarefa ainda" sobre um
        // quadro que pode estar cheio.
        return items === null ? { available: false, items: [] } : { available: true, items }
      } catch {
        return { available: false, items: [] }
      }
    }
  )
  appIpc.handle(Channels.boardDismiss, async (_e, id: string, dismissed: boolean) => {
    try {
      return await board.dismiss(id, dismissed)
    } catch {
      return null
    }
  })
  appIpc.handle(Channels.boardMove, async (_e, id: string, toStatus: BoardItemStatus) => {
    try {
      return await board.move(id, toStatus)
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Não foi possível mover o cartão.' }
    }
  })
  appIpc.handle(Channels.boardItemEvents, async (_e, boardItemId: string) => {
    try {
      return await board.listItemEvents(boardItemId)
    } catch {
      return []
    }
  })
  // Os prints da tarefa visual (app_anexar_print → cartão) e as miniaturas da tela.
  startBoardPrints({
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    board,
    changed: (projectId) => send(Channels.boardChanged, { projectId }),
    handle: (channel, listener) => appIpc.handle(channel, listener)
  })
  // O "Fala, PO" (poChat/): o chat com o PO a partir do quadro — só lê o quadro.
  startPoChat({
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    board,
    project: projectQueue,
    tasks: async (cwd) => (await buildTaskBoard(taskLedger(), { projectCwd: cwd, includeFinished: false })).items.map((t) => ({ title: t.title, status: t.status })),
    model: () => (loadConfig().board ?? DEFAULT_CONFIG.board).po.model,
    // O "Pedido do PO" aprovado entra como um plano: o mesmo caminho do "Enviar para implementação".
    registered: async (envios) => {
      handoffTracker.onRegistered(envios)
      await projectQueue.addPlan(envios).catch((err) => console.warn('[fala-po] fila do projeto:', (err as Error)?.message ?? err))
      for (const id of new Set(envios.map((e) => e.conversationId))) notifyHandoffChanged(id)
    }
  })
  // O painel do Scrum Master no escritório: só lê o banco; a conversa com o SM é arquivo.
  const scrumChatStore = new ScrumChatStore()
  const scrumConfig = () => scrumMasterConfig(loadConfig().board ?? DEFAULT_CONFIG.board)
  registerScrumIpc({
    repository: () => {
      try {
        return storageLifecycle.repository()
      } catch {
        return null
      }
    },
    master: scrumMaster,
    config: scrumConfig,
    history: scrumHistory,
    historyStrict: async () => {
      await scrumWriter.idle()
      return readScrumLogStrict()
    },
    log: scrumFeed.log,
    logFile: () => defaultScrumLogFile(),
    chat: new ScrumChatService({ store: scrumChatStore, history: scrumHistory, log: scrumFeed.log, config: scrumConfig, ask: askObserver }),
    chatStore: scrumChatStore,
    place: async (envio, etapaId) => {
      const progress = await loadPlanProgress(envio)
      const step = progress.steps.find((s) => s.id === etapaId)
      return step ? { n: step.n, total: progress.total } : null
    },
    handle: (channel, listener) => appIpc.handle(channel, listener)
  })
  // Tela de Planejamento: toda a lógica (validação, vigia, erros) mora em planningIpc.
  planningIpc = registerPlanningIpc({ handle: (channel, listener) => ipcMain.handle(channel, listener), send })
  // Envios de handoff no banco: o mesmo getter e a mesma identidade de projeto do Quadro.
  registerHandoffIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    projectId: (cwd) => board.projectId(cwd),
    tracker: handoffTracker,
    project: projectQueue
  })
  // A fila do quadro (um prompt por vez no plano) e a do projeto (um plano por vez na pasta).
  registerHandoffQueueIpc({
    // A ponte do celular: o handoffQueueEdit também atende o POST /api/ipc.
    handle: (channel, listener) => appIpc.handle(channel, listener),
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    tracker: handoffTracker,
    project: projectQueue,
    // Ação da faixa (tirar, editar, reordenar): a tela relê e o despachante confere.
    changed: notifyHandoffChanged
  })
  // O chip da autorização do PO: a foto e o "Revogar".
  poAuthorizations.registerIpc((channel, listener) => ipcMain.handle(channel, listener))
  ipcMain.handle(Channels.planningExportPdf, (e, req: unknown) => exportFlowPdf(e.sender, req))
  // Botão "Ver mockup" da tela de planejamento: lista os .html do plano e abre no Chrome.
  registerPlanningMockupsIpc((channel, listener) => ipcMain.handle(channel, listener))
  // Título automático da conversa (claude-haiku-5-5): a lógica mora em titles/.
  registerConversationTitleIpc({ handle: (channel, listener) => ipcMain.handle(channel, listener) })
  // Fila de espera das conversas, gravada no banco para sobreviver ao reinício.
  registerOutboxIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    queue: outboxQueue
  })
  // Central: decisor de destino (TypeSafe) e log de correções; a lógica mora em central/.
  centralIpc = registerCentralIpc({
    handle: (channel, listener) => ipcMain.handle(channel, listener),
    load: async (query) => storageLifecycle.repository().loadConversations({ ...query, digest: true }),
    subscribe: (handler) => storageLifecycle.subscribeChanges(handler),
    sandboxRoot,
    isSandbox: isSandboxPath,
    correctionsFile: () => join(getCacheInfo().localDir, 'central', 'corrections.jsonl')
  })
  appIpc.handle(Channels.tasksDetail, async (_e, taskId: string) => {
    try {
      return await buildTaskDetail(taskLedger(), taskId)
    } catch {
      return null
    }
  })
  // Histórico do contexto entregue ao agente e o olho das senhas: só IPC do PC,
  // nunca a ponte do celular.
  registerContextIpc({
    handle: (channel, handler) => ipcMain.handle(channel, handler),
    // Pela fila: apagar o histórico leva junto o que ainda nem foi gravado.
    repository: () => contextHistoryQueue,
    reveal: readSecretForReveal
  })
  // Chamadas e totais persistidos de uma conversa (`llm_calls`/`llm_usage_totals`),
  // para reconstruir a árvore de consumo de tokens ao reabrir uma conversa antiga —
  // com o que ainda está na fila de telemetria somado.
  ipcMain.handle(Channels.tokenUsageHistory, async (_e, convId: string): Promise<TokenUsageHistory> => {
    const [calls, totals] = await Promise.all([
      telemetryQueue.listLlmCalls(convId),
      telemetryQueue.listLlmUsageTotals(convId)
    ])
    return { calls, totals }
  })
  // Tempo somado dos turnos de uma conversa (`conversation_turn_time`): leve, sem as chamadas.
  ipcMain.handle(Channels.turnTimeTotals, async (_e, convId: string): Promise<TurnTimeTotals> => {
    return telemetryQueue.turnTimeTotals(convId)
  })
  ipcMain.handle(Channels.kvGet, (_e, key: string) => readPersistedKv(key))
  ipcMain.handle(Channels.kvSet, (_e, key: string, value: string) => {
    // Estado da tela e afins vão para o SQLite local: gravam sem o banco.
    if (!isLocalPersistedKey(key)) assertStorageWritable(true)
    return writePersistedKv(key, value)
  })
  ipcMain.handle(Channels.conversationsLoadAll, async () =>
    (await storageLifecycle.repository().loadConversations()).map((entry) => entry.payload)
  )
  // No query = the legacy "everything, tombstones included" read. A query narrows it
  // (first page per project, one project, or specific ids for the change feed).
  ipcMain.handle(Channels.conversationsLoadVersioned, async (_e, query?: ConversationQueryDto) => {
    const records = await storageLifecycle.repository().loadConversations(
      query ? { includeDeleted: true, ...query } : { includeDeleted: true }
    )
    // A revisão vista vira base do próximo compare-and-set da fila, e o que está
    // na fila aparece por cima do banco (recarregar não volta para a versão velha).
    conversationQueue.remember(records)
    return conversationQueue.overlay(records, query)
  })
  registerConversationQueueIpc(ipcMain, conversationQueue)
  // A conversa apagada (a tela manda a mudança `deleted` pela mesma fila): os
  // envios de handoff abertos dela param e o plano sai da fila do projeto — o
  // despachante exige a conversa existir, e o plano ficaria "rodando" para sempre.
  ipcMain.on(Channels.conversationsSync, (_event, raw) => {
    for (const change of parseConversationChanges(raw)) {
      if (change.deleted) handoffTracker.conversationDeleted(change.id)
      // As tarefas agendadas dela também param (tarefas/servico.ts).
      if (change.deleted) tarefasServico()?.conversaApagada(change.id)
      // E a sessão de suporte remoto aberta nela acaba junto.
      if (change.deleted) suporteCanais?.conversaApagada(change.id)
    }
  })
  ipcMain.handle(Channels.conversationsCountByProject, () =>
    storageLifecycle.repository().countConversationsByProject()
  )
  const projetosRecentes = async (): Promise<string[]> =>
    (await storageLifecycle.repository().countConversationsByProject())
      .filter((p) => p.cwd && !isSandboxPath(p.cwd))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => p.cwd)
  ipcMain.handle(Channels.pickDirectory, async (_e, uso?: unknown) => {
    // Só a escolha de PROJETO lembra a pasta; citar uma pasta na mensagem não mexe nela.
    const projeto = uso === 'projeto'
    const defaultPath = projeto ? await pastaInicialDoSeletor(app.getPath('userData'), projetosRecentes) : undefined
    const res = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory'], ...(defaultPath ? { defaultPath } : {}) })
    const pasta = res.canceled ? null : (res.filePaths[0] ?? null)
    if (projeto && pasta) await lembrarPastaDoProjeto(app.getPath('userData'), pasta)
    return pasta
  })

  ipcMain.handle(Channels.pickFile, async () => {
    const res = await dialog.showOpenDialog(mainWindow!, { properties: ['openFile'] })
    return res.canceled ? null : res.filePaths[0]
  })

  // Project-folder guard: true only when the path exists and is a directory.
  ipcMain.handle(Channels.pathExists, async (_e, p: string) => {
    try {
      const s = await fsStat(p)
      return s.isDirectory()
    } catch {
      return false
    }
  })

  ipcMain.handle(Channels.folderContents, (_e, p: unknown) => {
    if (typeof p !== 'string' || !p || p.length > 4096) throw new Error('Pasta inválida.')
    return folderContents(p)
  })

  // Projetos vindos de outro PC: acha a pasta deles aqui pela identidade do git.
  ipcMain.handle(Channels.findProjectFolders, async (_e, ids: unknown) => {
    if (!Array.isArray(ids)) return {}
    const validos = ids.flatMap((p: unknown) => {
      const { id, remoteGit, pastaGravada } = (typeof p === 'string' ? { id: p } : (p ?? {})) as { id?: unknown; remoteGit?: unknown; pastaGravada?: unknown }
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return []
      // A pasta gravada por outra instalação: só caminho absoluto, e a identidade do git ainda é conferida.
      const pasta = typeof pastaGravada === 'string' && pastaGravada.length < 1000 && isAbsolute(pastaGravada) ? pastaGravada : ''
      return [{ id, ...(typeof remoteGit === 'string' && remoteGit.length < 500 ? { remoteGit } : {}), ...(pasta ? { pastaGravada: pasta } : {}) }]
    }).slice(0, 200)
    return acharPastasDosProjetos(validos)
  })

  // Open a project folder in VS Code. First try the `code` CLI (handles folders
  // properly); if it isn't on PATH, fall back to VS Code's `vscode://` URL handler
  // (registered by the installer). Returns a status so the renderer can toast.
  ipcMain.handle(Channels.openInEditor, async (_e, dir: string): Promise<{ ok: boolean; message: string }> => {
    if (!dir) return { ok: false, message: 'Nenhuma pasta para abrir.' }
    const launched = await new Promise<boolean>((resolve) => {
      // shell:true so Windows resolves `code` → `code.cmd` via PATHEXT.
      const child = spawn(`code "${dir}"`, { shell: true, stdio: 'ignore', windowsHide: true })
      child.on('error', () => resolve(false))
      child.on('close', (code) => resolve(code === 0))
    })
    if (launched) return { ok: true, message: 'Abrindo no VS Code…' }
    try {
      await shell.openExternal('vscode://file/' + dir.replace(/\\/g, '/'))
      return { ok: true, message: 'Abrindo no VS Code…' }
    } catch {
      return {
        ok: false,
        message: 'Não foi possível abrir o VS Code. Verifique se está instalado e se o comando "code" está no PATH.'
      }
    }
  })

  ipcMain.handle(Channels.openInFolder, async (_e, dir: string): Promise<{ ok: boolean; message: string }> => {
    if (!dir) return { ok: false, message: 'Nenhuma pasta para abrir.' }
    // shell.openPath opens the folder itself in the OS file explorer; it resolves
    // with an empty string on success or an error description on failure.
    const err = await shell.openPath(dir)
    return err
      ? { ok: false, message: `Não foi possível abrir a pasta: ${err}` }
      : { ok: true, message: 'Abrindo a pasta no explorador…' }
  })

  // "Mostrar na pasta" das Memórias e o botão direito do VS Code do agente (revealFile.ts valida o caminho).
  ipcMain.handle(Channels.revealFile, (_e, req: unknown) =>
    revealFile(req, {
      memoriesDir: () => getCacheInfo().memoriesDir,
      knownProjects: async () => (await storageLifecycle.repository().countConversationsByProject()).map((p) => p.cwd),
      showItemInFolder: (path) => shell.showItemInFolder(path),
      openPath: (path) => shell.openPath(path)
    })
  )

  ipcMain.handle(
    Channels.mentionSearch,
    async (_e, root: string, query: string): Promise<MentionHit[]> => {
      if (!root) return []
      return searchProjectEntries(root, query)
    }
  )

  ipcMain.handle(Channels.listSkills, async (_e, root: string): Promise<SkillInfo[]> => {
    return listAgentSkills(root)
  })

  ipcMain.handle(
    Channels.projectTree,
    async (_e, root: string, keep: string[] = []): Promise<ProjectTree> => {
      if (!root) return { nodes: [], truncated: false, missing: [] }
      return readProjectTree(root, keep)
    }
  )

  ipcMain.handle(Channels.projectDir, (_e, root: unknown, rel: unknown): Promise<ProjectDirListing> => listProjectDir(root, rel))

  // Configurações → Skills: as skills do disco com nível e categoria (catálogo em níveis).
  ipcMain.handle(Channels.skillTierList, (): SkillTierRow[] =>
    skillTierRows(
      discoverSkills('', devUserHome() ?? homedir()),
      loadConfig().skillCatalog.overrides,
      new Set(skillNamesIn(skillKitRoot(app.getAppPath(), 'ecc')))
    )
  )
  // Configurações → Skills: procurar skills repetidas e juntar um grupo (Sonnet, só quando o usuário clica).
  registrarSkillRepetidas(ipcMain, {
    home: () => devUserHome() ?? homedir(),
    appDir: () => getCacheInfo().dir,
    localDir: () => getCacheInfo().localDir,
    env: async () => (await observerAccountFor(undefined, 'claude-sonnet-5-6', new Set()))?.env
  })
  // Aviso de modelos novos: lista oficial da Anthropic com o token da conta (o token não sai do main).
  registrarNovosModelos(ipcMain, {
    configDir: async () => (await observerAccountFor(undefined, undefined, new Set()))?.env?.CLAUDE_CONFIG_DIR ?? machineConfigDir()
  })

  // Sidebar: the project's own icon, if the folder happens to have one. Null is
  // the normal answer (the sidebar keeps the folder glyph), never an error.
  // Cor fixa dos projetos (projectColorStore.ts). Entrada validada aqui: array de caminhos absolutos.
  ipcMain.handle(Channels.projectColors, (_e, cwds: unknown) => projectColors.colorsFor(parseProjectColorCwds(cwds)))

  // "Organizar agora" (Configurações › Memorista): uma passada do bibliotecário na hora, mesmo sem mudança.
  ipcMain.handle(Channels.bibliotecarioAgora, async (): Promise<{ ok: boolean; message: string }> =>
    agendaBibliotecario ? mensagemDaPassada(await agendaBibliotecario.passada({ forcar: true })) : { ok: false, message: 'O bibliotecário ainda está iniciando. Tente de novo em instantes.' }
  )
  const logosDir = (): string => join(app.getPath('userData'), 'project-icons')
  ipcMain.handle(Channels.projectIcon, async (_e, root: string): Promise<string | null> => {
    try {
      if (typeof root !== 'string' || !root) return null
      // A logo escolhida pelo usuário vence a achada na pasta.
      return lerLogoEscolhida(logosDir(), root) ?? (await readProjectIcon(root))
    } catch {
      return null
    }
  })
  // Botão direito no projeto: "Trocar logo…" / "Voltar à logo automática" / "Trocar pasta do projeto…"
  // (a tela faz a troca: trocarPasta.ts). Devolve a logo nova (null = sem logo) ou null quando nada mudou (menu fechado, escolha cancelada).
  ipcMain.handle(Channels.projectIconMenu, (e, root: unknown): Promise<{ icon: string | null } | { trocarPasta: true } | null> => {
    if (typeof root !== 'string' || !root || root.length > 4096) return Promise.resolve(null)
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    return new Promise((done) => {
      let escolheu = false
      const temEscolhida = lerLogoEscolhida(logosDir(), root) !== null
      const menu = Menu.buildFromTemplate([
        {
          label: 'Trocar logo…',
          click: async () => {
            escolheu = true
            const r = await dialog.showOpenDialog(win!, { title: 'Escolha a logo do projeto', properties: ['openFile'], filters: [{ name: 'Imagens', extensions: LOGO_EXTENSOES }] })
            if (r.canceled || !r.filePaths[0]) return done(null)
            try {
              gravarLogoEscolhida(logosDir(), root, r.filePaths[0])
              done({ icon: lerLogoEscolhida(logosDir(), root) })
            } catch (err) {
              void dialog.showMessageBox(win!, { type: 'warning', message: 'Não foi possível usar essa imagem.', detail: (err as Error).message })
              done(null)
            }
          }
        },
        {
          label: 'Voltar à logo automática',
          enabled: temEscolhida,
          click: async () => {
            escolheu = true
            apagarLogoEscolhida(logosDir(), root)
            done({ icon: await readProjectIcon(root).catch(() => null) })
          }
        },
        { type: 'separator' },
        {
          label: 'Trocar pasta do projeto…',
          click: () => {
            escolheu = true
            done({ trocarPasta: true })
          }
        }
      ])
      menu.popup({ window: win, callback: () => { if (!escolheu) done(null) } })
    })
  })

  // Save a copy of a file the agent created into the user's Downloads folder and
  // reveal it (so "baixar" works on the desktop too, not only on the phone).
  ipcMain.handle(
    Channels.fileDownload,
    async (_e, path: string): Promise<{ ok: boolean; message: string; saved?: string }> => {
      if (!path) return { ok: false, message: 'Caminho de arquivo ausente.' }
      // Same rule the phone bridge applies: only a file the agent actually
      // offered (a `Write` deliverable or a `[[download:]]` marker) can be
      // copied out. Without this the channel would copy any path it is handed.
      const allowed = await downloadAllowlist.allows(path, async () => {
        const conversations = await storageLifecycle.repository().loadConversations()
        return conversations.map((c) => {
          const messages = (c.payload as Record<string, unknown>).messages
          return Array.isArray(messages) ? messages : []
        })
      })
      if (!allowed) {
        return { ok: false, message: 'Esse arquivo não foi disponibilizado para download pelo agente.' }
      }
      try {
        const src = await fsStat(path)
        if (!src.isFile()) return { ok: false, message: 'O caminho não é um arquivo.' }
        const downloads = app.getPath('downloads')
        let dest = join(downloads, basename(path))
        // Avoid clobbering an existing file: append " (1)", " (2)", …
        const ext = extname(dest)
        const stem = dest.slice(0, dest.length - ext.length)
        let n = 1
        while (await fsExists(dest)) dest = `${stem} (${n++})${ext}`
        await fsCopyFile(path, dest)
        shell.showItemInFolder(dest)
        return { ok: true, message: `Salvo em ${dest}`, saved: dest }
      } catch (err) {
        return { ok: false, message: `Falha ao baixar: ${String(err)}` }
      }
    }
  )

  ipcMain.handle(Channels.fileRead, async (_e, absolutePath: string) => {
    try {
      return await fsReadFile(absolutePath, 'utf8')
    } catch (err) {
      return `Erro ao ler arquivo: ${String(err)}`
    }
  })

  // Aba Preview: lê/converte o arquivo (texto, planilha) ou devolve a URL do
  // agent-preview:// (html/mídia), com a barreira de caminho sensível.
  ipcMain.handle(Channels.previewReadFile, (_e, path: string) => readPreviewFile(path))

  // Read a file as raw bytes (base64) for binary previews (PDF, images, xlsx…).
  // Capped at 50 MB so a huge file can't blow up the IPC payload / renderer memory.
  ipcMain.handle(Channels.fileReadBytes, async (_e, absolutePath: string): Promise<FileBytes> => {
    try {
      const buf = await fsReadFile(absolutePath)
      if (buf.byteLength > 50 * 1024 * 1024) {
        return { ok: false, error: 'Arquivo muito grande para visualizar (limite de 50 MB).' }
      }
      return { ok: true, base64: buf.toString('base64'), size: buf.byteLength }
    } catch (err) {
      return { ok: false, error: `Erro ao ler arquivo: ${String(err)}` }
    }
  })

  // Composer: a pasted line that looks like a local path — stat only, no
  // bytes read, so the agent opens the ORIGINAL path with its own tools.
  ipcMain.handle(Channels.resolvePastedPath, async (_e, rawPath: string): Promise<ResolvedPastedRef> => {
    return resolvePastedPath(rawPath)
  })

  // Composer: a pasted line that looks like a file URL — download it to disk
  // (streaming) and hand back the saved path, never the bytes.
  ipcMain.handle(
    Channels.downloadPastedUrl,
    async (_e, url: string, convId: string): Promise<ResolvedPastedRef> => {
      return downloadPastedUrl(url, convId)
    }
  )

  // Composer: anexo de um rascunho vai para o disco; o rascunho guarda o caminho.
  ipcMain.handle(Channels.stashDraftAttachment, (_e, convId: unknown, file: unknown) => stashDraftAttachment(convId, file))
  ipcMain.handle(Channels.discardDraftAttachments, (_e, convId: unknown, paths: unknown) => discardDraftAttachments(convId, paths))
  ipcMain.handle(Channels.promoteDraftAttachments, (_e, convId: unknown, paths: unknown) => promoteDraftAttachments(convId, paths))

  /**
   * O modo Automático, resolvido AQUI e não no renderer.
   *
   * A sessão do SDK fixa o modelo pela vida dela, então a escolha do turno tem
   * de acontecer antes de a sessão existir — e este handler é o único ponto que
   * tem ao mesmo tempo a mensagem que vai ser enviada e o poder de criar a
   * sessão. A decisão em si mora em `typesafe/execution.ts` (testável sem
   * Electron); aqui fica só o IO dela.
   */
  const autoStart = async (opts: StartAgentOptions): Promise<AutoStartDecision> => {
    // Os candidatos são a MESMA lista que o seletor manual oferece agora: Claude
    // sempre, e os GPT só com login do ChatGPT no ar. A checagem mora aqui, e não
    // em `typesafe/execution.ts`, para aquela camada continuar pura (testável sem
    // Electron nem IO). Sem login, `models` fica ausente e vale o padrão de lá.
    //
    // `codexStatus()` e não `isCodexConnected()`: a versão assíncrona espera a
    // carga dos tokens em vez de ler "deslogado" de uma carga que ainda não
    // terminou — a primeira mensagem logo após abrir o app cairia nisso.
    const candidates = (await codexStatus()).connected
      ? [...CLAUDE_MODELS, ...OPENAI_MODELS].map((model) => model.id)
      : undefined
    // O usuário pode restringir ainda mais essa lista nas configurações do
    // TypeSafe (Geral → seção do Automático). Vazio = sem restrição — o
    // filtro só entra quando há algo marcado, e nunca esvazia a lista por
    // completo (um subconjunto vazio por engano não pode travar o envio).
    const allowed = loadConfig().typesafe.allowedAutoModels
    const models =
      allowed.length > 0
        ? (candidates ?? autoModelCandidates()).filter((model) => allowed.includes(model))
        : candidates
    const decision = await resolveAutoStart(
      {
        autoPrompt: opts.autoPrompt,
        live: autoSessions.get(opts.convId),
        hasSession: sessions.has(opts.convId)
      },
      // Teto de 3 s: é o caminho que segura o envio. Passou, sai o par padrão.
      // `selection`: só a dimensão em Automático é perguntada; a fixa é a do
      // usuário (o esforço fixo recortado ao modelo que sair).
      {
        ...(models && models.length > 0 ? { models } : {}),
        selection: { model: opts.model ?? AUTO_MODEL, effort: opts.effort },
        timeout: TYPESAFE_BLOCKING_TIMEOUT_MS
      }
    )
    // A escolha é anunciada em TODO turno, inclusive quando repete o par
    // anterior: o que o usuário precisa saber é COM QUE modelo a mensagem dele
    // saiu, não se isso mudou desde a última. Vai como `provider-switch`, que o
    // chat e o cliente do celular já renderizam como nota de sistema.
    //
    // Sem nota não há o que anunciar — um religar sem turno não escolheu nada.
    // `fromModel: AUTO_MODEL` marca o evento como ANÚNCIO do Automático (e não
    // troca de provedor): o renderer não sobrescreve com ele o modelo nem o
    // esforço gravados na conversa, que continuam sendo os sentinels.
    if (decision.note) {
      const event: ChatEvent = {
        kind: 'provider-switch',
        id: randomUUID(),
        fromModel: AUTO_MODEL,
        model: decision.execution.model,
        effort: decision.execution.effort,
        fastMode: false,
        text: decision.note
      }
      send(Channels.agentEvent, { convId: opts.convId, event })
      remote.broadcast(opts.convId, event)
    }
    return decision
  }

  // Função nomeada (e não só o handler do IPC): o `agent:send` a chama também,
  // para refazer a sessão de uma tarefa MCP que pede outro modelo. Nesse caso
  // (`keepPrevious`) a sessão antiga só é descartada DEPOIS que a nova subiu: se
  // a nova falhar, a antiga continua a da conversa, com o lease dela.
  //
  // Quem chama SEMPRE está dentro do `sessionLock` da conversa (o handler do
  // agent:start e a troca do agent:send): duas subidas da mesma conversa nunca
  // se cruzam, então nunca ficam duas sessões vivas nem uma substituída sem dispose.
  // O lock NÃO tem prazo e nada nele é abandonado: quem tem prazo é cada passo
  // que pode travar (sessionSteps.ts — lease, retomada). Um passo que estoura
  // falha a subida, e ela desfaz o que criou (lease, sessão) antes de sair do lock.
  const sessionLock = createConversationLock()
  // Conversa parada acima do limiar: o app compacta sozinho, pelo caminho do
  // `/compact` digitado (mesma trava e lease de todo envio). Kimi e handoff ficam
  // de fora: janela própria e compactação por etapa (stageCompaction.ts).
  const idleCompactor = createIdleCompactor({
    threshold: (convId) => {
      const live = sessions.get(convId)?.liveOptions()
      if (!live?.model?.trim() || live.handoff || isKimiModel(live.model)) return null
      return idleCompactAt(contextLimitFor(live.model), compactarEm(process.env['AGENTCODE_COMPACTAR_EM']))
    },
    compact: (convId) => {
      const idle = (): ProviderFailoverSession | null => {
        const session = sessions.get(convId)
        return session && session.isAlive() && !session.isTurnActive() && !session.hasBackgroundWork() ? session : null
      }
      void sessionLock.run(convId, async () => {
        if (!idle()) return
        assertStorageWritable()
        const acquiredHere = !sessionLeases.has(convId)
        if (acquiredHere) await acquireSessionLease(convId)
        const session = idle()
        if (!session) {
          if (acquiredHere) await releaseSessionLease(convId)
          return
        }
        logSession('idle-compact', { convId })
        // A linha põe a tela em "trabalhando": mensagem mandada agora espera na fila o resumo acabar.
        const event: ChatEvent = { kind: 'status', id: randomUUID(), text: 'Conversa parada: compactando para a próxima resposta sair mais rápido…' }
        send(Channels.agentEvent, { convId, event })
        remote.broadcast(convId, event)
        await session.send('/compact')
      }).catch((error: unknown) => logSession('idle-compact-failed', { convId }))
    }
  })
  // "Continuar na conta X" no turno de uma tarefa MCP que terminou em erro: a
  // mesma recusa da retomada automática (regra 2) — o app não continua tarefa.
  const withContinueRefusal = (convId: string, deps: AccountSwitchDeps | undefined): AccountSwitchDeps | undefined =>
    deps && {
      ...deps,
      continueRefused: () => (mcpInbound.refusal(convId, { text: '', kind: 'recovery' }) ? MCP_NO_CONTINUE_WARNING : null)
    }
  const startAgentSession = async (
    opts: StartAgentOptions,
    { keepPrevious = false }: { keepPrevious?: boolean } = {}
  ) => {
    assertStorageWritable()
    const { convId } = opts
    // A sessão que a troca (`keepPrevious`) vai substituir, lida ANTES de qualquer
    // `await`. Com o lock, só o descarte da conversa (agent:dispose) pode tirá-la
    // do mapa no meio — conferido no fim.
    const previous = keepPrevious ? sessions.get(convId) : undefined
    // Tarefa com worktree cuja pasta sumiu (apagada à mão ou em outro PC): trabalha na pasta do projeto.
    const escolhida = await pastaDoAgente(opts.cwd, opts.cwdProjeto, (p) => fsStat(p).then((st) => st.isDirectory(), () => false))
    if (escolhida.caiuNoProjeto) logSession('worktree-ausente', { convId })
    opts = { ...opts, cwd: escolhida.pasta }
    const project = await fsStat(opts.cwd).catch(() => null)
    if (!project?.isDirectory()) throw new Error('A pasta local do projeto não foi localizada nesta instalação.')
    // Conversa de tarefa MCP: servidores do chamador, "Permitir tudo" e o modelo
    // fixo, do registro do main. O `inboundMcp` do renderer nunca passa daqui.
    opts = mcpInbound.sessionOptions(opts)
    // Agent Manager: modelo e esforço vêm da configuração do planejamento e saem
    // concretos — o Automático da conversa (logo abaixo) não roda para ele.
    opts = await planningStartOptions(opts, { config: () => loadConfig().planning })
    // Sessão viva com trabalho em background (subagente, shell, loop agendado):
    // trocá-la mataria esse trabalho em silêncio — o SDK fecha o stdin do processo
    // antigo e o mata segundos depois, com tudo o que rodava nele. Então ela fica:
    // a mensagem sai no modelo/esforço dela e o Automático nem é consultado (a
    // nota dele anunciaria um par que não vai rodar). Mesmo padrão da troca de
    // conta (providerFailover.ts, `tryPending`). A troca da tarefa MCP
    // (`previous`) não passa por aqui, nem o descarte explícito (Parar sessão,
    // agent:dispose). Sessão morta não segura nada: segue o caminho de sempre.
    const kept = previous ? undefined : sessions.get(convId)
    if (kept?.isAlive() && kept.hasBackgroundWork()) {
      const live = kept.liveOptions()
      // Pasta e config MCP trocadas não podem sumir caladas: ficam registradas e avisadas.
      const cwdChanged = opts.cwd !== live.cwd
      const mcpChanged = JSON.stringify(opts.inboundMcp ?? null) !== JSON.stringify(live.inboundMcp ?? null)
      logSession('session-kept', {
        convId, reason: 'background', background: true, model: live.model, effort: live.effort, cwdChanged, mcpChanged
      })
      const changed =
        (!isAutoModel(opts.model) && opts.model !== live.model) || (!isAutoEffort(opts.effort) && opts.effort !== live.effort)
      if (changed || cwdChanged || mcpChanged || opts.autoPrompt?.message.trim()) {
        const deferred = [cwdChanged ? 'de pasta' : '', mcpChanged ? 'da configuração MCP' : ''].filter(Boolean).join(' e ')
        const event: ChatEvent = {
          kind: 'status',
          id: randomUUID(),
          text: `Há trabalho em background rodando nesta conversa: mantive a sessão atual (${live.model ?? 'modelo padrão'}${live.effort ? `, esforço ${live.effort}` : ''}) para não interrompê-lo.` +
            (deferred ? ` A troca ${deferred} fica para quando o background terminar (vale na próxima sessão desta conversa).` : '')
        }
        send(Channels.agentEvent, { convId, event })
        remote.broadcast(convId, event)
      }
      return { ok: true, claudeAccountId: storableSessionAccount(convId, conversationAccount(convId)) }
    }
    // O estado por conversa (Manager, origem do Automático, pasta) é da sessão
    // que sobe. Numa troca (`previous`), só é gravado depois que a nova subiu e
    // assumiu: se ela falhar ou perder a vez, a antiga continua com o dela.
    const planningRef = { convId, planning: opts.planning }
    let autoLive: AutoStartDecision['live'] | undefined
    // Houve turno no Automático e o par dele não reaproveitou a sessão viva (o
    // motivo da troca no log de sessões).
    let autoTurn = false
    const commitState = (cwd: string): void => {
      planningConversations.track(planningRef)
      if (autoLive) autoSessions.set(convId, autoLive)
      else autoSessions.delete(convId)
      sessionCwds.set(convId, cwd)
    }
    if (isAutoModel(opts.model) || isAutoEffort(opts.effort)) {
      const auto = await autoStart(opts)
      autoLive = auto.live
      autoTurn = !!opts.autoPrompt?.message.trim() && !auto.reuse
      // Reaproveitar só quando a sessão viva JÁ é o que este start pede: nunca
      // numa troca (`previous`: ela existe justamente porque a viva não serve),
      // e só se a viva está no modelo decidido e com a mesma config MCP (uma
      // sessão aberta antes da config MCP, ou num modelo trocado por cota, não
      // serve para a tarefa só porque o par do Automático repetiu).
      // Sessão cuja query já morreu nunca serve: cada envio falharia e a recuperação
      // gastaria as tentativas nela. Cai no caminho abaixo, que descarta `replaced`
      // (fora do mapa + dispose) e sobe outra.
      const liveSession = sessions.get(convId)
      const live = liveSession?.liveOptions()
      const reuse =
        auto.reuse &&
        !previous &&
        !!live &&
        !!liveSession?.isAlive() &&
        (!opts.inboundMcp && !live.inboundMcp
          ? true
          : !!opts.inboundMcp && !!live.inboundMcp && live.model === auto.execution.model)
      if (reuse) {
        // Guardado ANTES de voltar: mesmo com o par repetindo, a origem dele pode
        // ter mudado (o fallback do turno anterior virou decisão agora), e é a
        // origem que manda no turno seguinte.
        commitState(opts.cwd)
        return { ok: true, claudeAccountId: storableSessionAccount(convId, conversationAccount(convId)) }
      }
      // Os sentinels `auto` (modelo e esforço) NUNCA chegam ao provedor: daqui
      // para baixo a sessão é montada no par concreto que a decisão devolveu
      // (esforço ausente = modelo sem esforço). O parâmetro é reatribuído
      // de propósito — todo o resto do handler já lê deste objeto, e duplicá-lo
      // num segundo nome abriria espaço para um caminho continuar no sentinel.
      opts = { ...opts, model: auto.execution.model, effort: auto.execution.effort }
    }
    if (!previous) commitState(opts.cwd)
    // Conta Claude da conversa: a gravada (se ainda conectada) ou a regra de
    // conversa nova, pela última leitura guardada — sem consultar, para não
    // atrasar o primeiro envio. Os observadores seguem a mesma conta.
    const claudeAccountId = await resolveSessionAccount(convId, opts.claudeAccountId, opts.model)
    opts = { ...opts, claudeAccountId }
    // Replace only THIS conversation's session; others keep running.
    const replaced = previous ? undefined : sessions.get(convId)
    if (!previous) {
      if (replaced) {
        // Descartada = fora do mapa NA HORA, antes de qualquer `await`: nenhum
        // agent:send nem "agora" envia para uma sessão descartada enquanto esta
        // subida espera o lease ou a retomada. O turno de tarefa MCP que estava
        // aberto nela se perdeu: termina em erro já, não quando (e se) a nova subir.
        const was = replaced.liveOptions()
        logSession('session-replaced', {
          convId, reason: !replaced.isAlive() ? 'dead' : autoTurn ? 'auto-pair' : 'config',
          background: replaced.hasBackgroundWork(), model: was.model, effort: was.effort
        })
        sessions.delete(convId)
        replaced.dispose()
        // O dispose não emite `result`/`error`: o turno aberto nela acabou aqui.
        handoffTracker.sessionEnded(convId)
        mcpInbound.onSessionInstalled(convId)
      }
      await releaseSessionLease(convId)
    }
    // O lease referencia a linha da conversa: a fila grava antes (a tela já
    // entregou a mudança — o IPC chega em ordem). Sem banco ou estourado o prazo,
    // segue: o lease abaixo diz o motivo, e a mensagem continua na tela.
    if (!previous) await conversationQueue.flush([convId], START_FLUSH_MS)
    // Aquisição com prazo próprio (sessionLeases.ts): estourou, nada foi
    // instalado e o lease que chegar tarde é solto — não há o que desfazer aqui.
    const repository =
      previous && sessionLeases.has(convId) ? storageLifecycle.repository() : (await acquireSessionLease(convId)).repository
    // A sessão sobrevive a uma reconexão automática (o repositório da aquisição é
    // fechado por setOffline): tudo o que ela usa durante a vida resolve o
    // repositório ATIVO a cada chamada, como o keeper do lease (activeRepository.ts).
    const activeRepository = (): PersistenceRepository => storageLifecycle.repository()
    const sessionStore = activeSessionStore(activeRepository, convId)
    const resumeMarker = activeResumeMarker(activeRepository)
    // A sessão anterior não tem transcript em lugar nenhum (nem disco, nem banco):
    // retomar travaria a conversa para sempre (o renderer reenvia o mesmo id).
    // Sobe uma sessão nova e avisa; as mensagens na tela ficam. Só esse caso —
    // prazo, banco e verificação continuam falhando como antes.
    let lostResume: string | undefined
    try {
      // Prazo total (RESUME_PREPARE_DEADLINE_MS): estourou, falha com erro claro
      // — nunca sobe sem retomar em silêncio — e o lease que esta subida pegou é
      // solto antes de sair do lock.
      if (opts.resume && (await prepareSessionResumeWithin(repository, convId, opts.cwd, opts.resume)) === 'missing') {
        lostResume = opts.resume
        opts = { ...opts, resume: undefined }
      }
    } catch (error) {
      if (!previous) await releaseSessionLease(convId)
      throw error
    }
    let s!: ProviderFailoverSession
    // Conversa de handoff: o acompanhamento dos envios passa a olhá-la.
    if (opts.handoff) handoffTracker.attach(convId, opts.cwd)
    const emit = (event: ChatEvent): void => {
      send(Channels.agentEvent, { convId, event })
      // Todo terminal de erro da conversa (AgentSession e failover passam por aqui).
      if (event.kind === 'error') {
        logSession('turn-error', {
          convId, incomplete: event.incomplete === true, retryable: event.retryable,
          usageExhausted: event.usageExhausted, turnIds: event.turnIds
        })
      }
      // Antes do `return` abaixo: o acompanhamento precisa do `turn-start`.
      if (opts.handoff) handoffTracker.observe(convId, opts.cwd, event)
      // Código ao vivo do monitor do escritório: efêmero e só da tela local. Para
      // aqui, num ponto só: não vai ao celular, não autoriza download, não fecha
      // tarefa MCP e nenhum observador (quadro, PO, memorista) o vê — até
      // 10 por segundo por bloco seria só custo para todos eles. O `turn-start`
      // (identidade de turno) também é só da tela local: estado, não conteúdo.
      if (event.kind === 'tool-input-delta' || event.kind === 'turn-start') return
      remote.broadcast(convId, event)
      // Fim de turno de uma tarefa MCP (resposta, erro) sai daqui.
      mcpInbound.onEvent(convId, event)
      // O consumo lido pela sessão vira a última leitura da conta dela.
      if (event.kind === 'rate-limit') recordSessionRateLimit(convId, event.limits)
      // Recorded here, not inside the bridge: the desktop download must be
      // authorized whether or not the phone bridge is running.
      downloadAllowlist.track(event)
      // Daqui para baixo só observadores (quadro, PO, memorista), e a
      // conversa do Agent Manager não alimenta nenhum deles.
      idleCompactor.observe(convId, event)
      if (!planningConversations.observed(convId)) return
      // O quadro se alimenta do tee: do snapshot autoritativo
      // (`task-list`) — nunca dos eventos incrementais, que congelam o quadro
      // quando o app perde um deles — e do fim do turno (`result`/`error`), que
      // é quando o que ficou "fazendo" volta para "a fazer" (ver boardService.ts).
      board.observe(convId, opts.cwd, event)
      // O PO lê o mesmo tee e fecha o turno com a auditoria — é lá que dá para
      // ver o que terminou de verdade (a abertura entra pelo `noteUserMessage`).
      //
      // O fechamento que o `board.observe` acabou de enfileirar espera pelo
      // `po.settled`, e quem registra a análise em voo é a chamada abaixo. O que
      // garante essa ordem não é a posição das linhas aqui: `Po.start`
      // (po/po.ts) põe a análise no conjunto de forma SÍNCRONA, ainda neste
      // tick, enquanto `closeTurn` (board/boardService.ts) só encadeia uma closure
      // — o `waitForPo` de dentro dela roda num microtask posterior, quando o
      // registro já aconteceu nas duas ordens possíveis. Trocar estas duas
      // linhas de lugar não muda nada; o que quebraria a garantia é registrar a
      // análise depois de um `await` em `Po.start`, ou perguntar pelo
      // `poSettled` ainda no tick do evento.
      po.observe(convId, event)
      // O memorista lê o MESMO tee: as chamadas de ferramenta viram evidência do
      // que o turno fez e o `result` dispara a análise. Ele escreve no acervo de
      // memórias, nunca no chat — nada daqui volta para este `emit`.
      memorista.observe(convId, event)
    }
    s = new ProviderFailoverSession(opts, (sessionOptions, sessionEmit, sessionComplete) => new AgentSession(
      sessionOptions,
      getBrowser(convId),
      // Tag every event/permission with the conversation so the renderer can
      // route it to the right chat, even across concurrent sessions. Events are
      // also teed to any connected phones over the remote bridge (SSE).
      sessionEmit,
      (req) => {
        // Pergunta (AskUserQuestion) numa tarefa MCP também volta ao chamador.
        mcpInbound.onPermissionRequest(convId, req)
        send(Channels.agentPermissionRequest, { convId, req })
        if (opts.handoff) handoffTracker.notePermission(convId, req.id, true, req.toolName)
      },
      (id) => {
        mcpInbound.onPermissionClosed(convId, id)
        send(Channels.agentPermissionExpired, { convId, id })
        if (opts.handoff) handoffTracker.notePermission(convId, id, false)
      },
      sessionStore,
      async (sessionId, mirrorFailed) => {
        if (mirrorFailed) {
          await resumeMarker.markSessionResumeReady(convId, sessionId, false)
          throw new StorageError('SESSION_HANDOFF_INCOMPLETE', 'O SDK informou falha no espelhamento do transcript.')
        }
        await verifyMirroredSession(resumeMarker, sessionStore, convId, sessionId, opts.cwd)
      },
      // Na cópia isolada de desenvolvimento, a sessão descobre as skills na mesma
      // "home" em que o sync as expõe (devUserHome); no app instalado é a do usuário.
      { appRoot: app.getAppPath(), ...(devUserHome() ? { userHome: devUserHome()! } : {}) },
      sessionComplete,
      // Grava cada chamada de LLM em `llm_calls` (árvore de consumo de tokens),
      // pelo repositório ativo.
      // Pela fila de telemetria: lotes a cada ~3 s, totais somados em memória.
      telemetryQueue,
      // Fila durável de entrada: não ligada aqui (comportamento anterior mantido).
      undefined,
      // Reparo do espelho depois de um mirror_error: reenvia o transcript local
      // por um store que não duplica entradas sem uuid e passa pela MESMA
      // verificação acima — resume_ready só vira true se ela passar.
      async (sessionId, configDir) => {
        // O store de replay tem estado por tentativa: criado agora, no repositório
        // ativo — não no da aquisição, que uma reconexão pode ter fechado.
        const replayStore = activeReplayStore(activeRepository, convId, () => replayDedupStore(sessionStore))
        await replayLocalTranscript(sessionId, replayStore, { cwd: opts.cwd, configDir })
        await verifyMirroredSession(resumeMarker, sessionStore, convId, sessionId, opts.cwd)
      },
      // Pela fila do histórico: as gravações do mesmo turno viram uma.
      contextHistoryQueue,
      (event) => send(Channels.contextTurnsChanged, event)
    ), emit, async (provider) =>
      provider === 'gpt' ? isCodexConnected() : claudeAccounts.isConnected(conversationAccount(convId) ?? claudeAccountId),
    async () => {
        if (sessions.get(convId) !== s) return
        // Visível para o `agent:wait-turn-end`: o turno só acabou de fato com o lease solto.
        const release = releaseSessionLease(convId)
        turnLeaseReleases.set(convId, release)
        try {
          await release
        } finally {
          if (turnLeaseReleases.get(convId) === release) turnLeaseReleases.delete(convId)
        }
    },
    // Várias contas Claude: troca de conta no fim do turno e no estouro. A
    // aquisição do lease dela entra no MESMO lock (toda aquisição da conversa
    // passa por ele: nenhuma se cruza com a de um agent:start/agent:send) e, na
    // vez dela, confere se esta sessão ainda é a da conversa.
    withContinueRefusal(convId, accountSwitchDepsFor(convId, () =>
      sessionLock.run(convId, async () => {
        if (sessions.get(convId) !== s) throw new Error('a sessão desta conversa foi trocada antes da troca de conta')
        if (!sessionLeases.has(convId)) await acquireSessionLease(convId)
      })
    )))
    if (!previous) {
      // Defesa: com o lock nada sobe no meio e a descartada já saiu do mapa; se
      // ainda assim houver outra lá, ela é substituída agora — com dispose.
      const stale = sessions.get(convId)
      stale?.dispose()
      if (stale) handoffTracker.sessionEnded(convId)
      sessions.set(convId, s)
      // Sessão nova: o turno de tarefa MCP que estava aberto se perdeu (erro).
      mcpInbound.onSessionInstalled(convId)
    }
    // Sem prazo aqui de propósito: `start()` não espera o CLI responder (cria o
    // `query()` e devolve), só lê disco local e sobe o proxy local do Codex. Um
    // prazo por fora deixaria o CLI subir DEPOIS do dispose, como processo órfão.
    let ok = false
    try {
      ok = await s.start()
      if (ok) {
        logSession('session-start', { convId, model: opts.model, effort: opts.effort, account: claudeAccountId, resume: !!opts.resume })
        if (lostResume) {
          console.warn(`[resume] sessão ${lostResume} sem transcript para ${convId}: subiu sessão nova`)
          emit({
            kind: 'status',
            id: randomUUID(),
            text: 'Não encontrei o histórico desta conversa, então o agente começou do zero. As mensagens continuam aqui, mas ele não lembra do que foi dito antes.'
          })
        }
      }
    } catch (error) {
      console.error(`Agent failed to start for conversation ${convId}:`, error)
    }
    if (!ok) {
      if (sessions.get(convId) === s) sessions.delete(convId)
      s.dispose()
      // A antiga (keepPrevious) segue viva e dona do lease — e com o estado dela
      // (Manager, Automático, pasta), que a troca não chegou a gravar.
      if (!previous) await releaseSessionLease(convId)
    } else if (previous) {
      if (sessions.get(convId) !== previous) {
        // A conversa foi descartada durante a subida (agent:dispose não entra no
        // lock): a nova perde a vez e morre aqui, sem processo órfão.
        s.dispose()
        throw new Error('outra sessão assumiu a conversa durante a troca')
      }
      // A nova subiu: só agora ela vira a da conversa e a antiga é descartada (o
      // `complete` da antiga já não solta o lease: ela deixou de ser a da conversa).
      sessions.set(convId, s)
      commitState(opts.cwd)
      const was = previous.liveOptions()
      logSession('session-replaced', {
        convId, reason: 'mcp-model', background: previous.hasBackgroundWork(), model: was.model, effort: was.effort
      })
      previous.dispose()
      // O dispose não emite `result`/`error`: o turno aberto na antiga acabou aqui.
      handoffTracker.sessionEnded(convId)
      mcpInbound.onSessionInstalled(convId)
    }
    // Escolha provisória (lista de contas não lida do banco) não vai para a conversa.
    return { ok, claudeAccountId: storableSessionAccount(convId, claudeAccountId) }
  }
  ipcMain.handle(Channels.agentStart, (_e, opts: StartAgentOptions) =>
    sessionLock.run(opts.convId, () => startAgentSession(opts))
  )

  /** Id de tarefa MCP vindo da tela (fronteira do IPC): string curta, ou nada. */
  const validTaskId = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 200

  /** O estado REAL da sessão viva da conversa: modelo atual e se tem a config MCP. */
  const liveMcpState = (convId: string): LiveSessionState | null => {
    const live = sessions.get(convId)?.liveOptions()
    return live ? { model: live.model, mcp: !!live.inboundMcp } : null
  }

  ipcMain.handle(
    Channels.agentSend,
    async (
      _e,
      convId: string,
      text: string,
      images?: ImageAttachment[],
      files?: FileAttachment[],
      fileRefs?: FileRefAttachment[],
      messageUuid?: string,
      messageKind?: AgentMessageKind,
      mcpTaskId?: unknown
    ) => {
      // Diagnóstico: o envio é quando o usuário vê a janela travar; liga o perfil por 90 s.
      mainFreezeWatch?.arm(90_000)
      assertStorageWritable()
      // O item da fila que é de uma tarefa MCP diz QUAL tarefa (o id); sem id, é
      // mensagem do usuário — nunca herda modelo, pin nem config de tarefa. O
      // texto nunca identifica tarefa. `recovery` (retomada automática) é só de
      // mensagem do usuário: nunca continua tarefa.
      const mcpSend: McpSend = {
        text,
        ...(validTaskId(mcpTaskId) ? { taskId: mcpTaskId } : {}),
        kind: messageKind === 'recovery' ? 'recovery' : 'normal',
        ...(typeof messageUuid === 'string' && messageUuid ? { messageUuid } : {})
      }
      // Regra 1: id de tarefa que não está viva (terminou, cancelada, erro, app
      // reiniciado) é RECUSADO — nunca rebaixado a mensagem do usuário. Regra 2:
      // retomada automática depois de turno de tarefa, idem. Conferido aqui, de
      // novo dentro do lock (a tarefa pode ter acabado enquanto esperava) e logo
      // antes de enviar (idem, durante a gravação dos anexos).
      const refuse = (): void => {
        const refused = mcpInbound.refusal(convId, mcpSend)
        if (refused) throw new Error(refused)
      }
      refuse()
      // Conversa com tarefa MCP: a sessão viva tem de estar no modelo (e com a
      // config MCP) que este envio exige — o da tarefa, ou, para a mensagem do
      // usuário depois dela, o da conversa. Não está: refaz a sessão (mesmas
      // opções, retomando a conversa) ANTES de gravar anexos e de avisar
      // PO e memorista — falhou, nada foi gravado nem anunciado, a tarefa vira
      // erro e o envio também. Nunca roda calado no modelo errado. A troca entra
      // no lock da conversa, como todo agent:start: nada sobe no meio dela. O
      // lock não tem prazo; o lease e a retomada têm (sessionSteps.ts): estourou
      // um deles, a tarefa vira erro com o motivo e o envio falha.
      const target = await sessionLock.run(convId, async () => {
        refuse()
        // Sem sessão viva não há o que refazer nem para onde enviar: erro claro
        // antes de pegar lease (um lease sem sessão ficaria renovando à toa).
        if (!sessions.get(convId)) throw new Error(NO_LIVE_SESSION)
        const acquiredHere = !sessionLeases.has(convId)
        if (acquiredHere) await acquireSessionLease(convId)
        const mcpRestart = mcpInbound.restartForSend(convId, mcpSend, liveMcpState(convId))
        if (mcpRestart) {
          const started = await startAgentSession(mcpRestart, { keepPrevious: true }).catch((error: unknown) => ({
            ok: false,
            error
          }))
          mcpInbound.clearRestart(convId)
          if (!started.ok) {
            const why = 'error' in started ? String(started.error) : 'a sessão não subiu'
            mcpInbound.failStart(convId, mcpSend, `Não consegui trocar o modelo da conversa: ${why}`)
            throw new Error(`Não consegui trocar o modelo da conversa: ${why}`)
          }
        }
        // Depois dos `await` acima (lease, troca): a sessão em que este envio mexe
        // é a que está no mapa AGORA — o descarte da conversa e o lease perdido
        // não entram no lock e tiram a sessão do mapa. Sem sessão viva, erro claro
        // (e a tarefa vira erro), nunca "enviado" para uma sessão descartada. A
        // tarefa também pode ter acabado durante a espera: a recusa vale de novo.
        const session = sessions.get(convId)
        if (!session) {
          // A sessão saiu durante a espera: o lease que ESTA operação pegou não
          // fica instalado sem dona — é solto antes de sair do lock.
          if (acquiredHere) await releaseSessionLease(convId)
          throw new Error(NO_LIVE_SESSION)
        }
        refuse()
        // Tarefa que pediu o modelo: a troca por cota deste turno não troca de modelo.
        session.pinModel(mcpInbound.pinForSend(convId, mcpSend))
        return session
      }).catch((error: unknown) => {
        // A tarefa deste envio vira erro com o motivo (a que já não estava viva
        // não muda — a recusa não mexe nela).
        mcpInbound.failStart(convId, mcpSend, error instanceof Error ? error.message : String(error))
        throw error
      })
      // Non-image files are saved to disk and referenced by path so the agent can
      // open them with its own tools (Read, scripts, etc.). Pasted-by-reference
      // files (fileRefs) are already on disk — local path or main's own
      // download — so they join the same note without another save.
      // Conversa do Agent Manager: nenhum dos três observadores abaixo a acompanha.
      const observed = planningConversations.observed(convId)
      // Imagem também leva o caminho na nota (além do bloco inline): o original
      // quando conhecido, senão uma cópia gravada agora. Sem caminho o agente só
      // via o nome — e o Manager não a traz ao plano com plan_midia_importar.
      const imgs = splitImagesForNote(images)
      const toSave = [...(files ?? []), ...imgs.toSave]
      const saved: Array<{ name: string; path: string }> =
        toSave.length > 0 ? await saveAttachments(convId, toSave) : []
      const finalText = buildAttachmentNote(text, [...saved, ...imgs.refs, ...(fileRefs ?? [])])
      refuse()
      // Tarefa MCP só roda na sessão que foi preparada para ela: se outra assumiu
      // a conversa enquanto os anexos eram gravados, erro claro em vez de rodar
      // no modelo de outra sessão. Mensagem do usuário segue para a da conversa
      // — se ainda houver uma viva; sem nenhuma, erro claro.
      const current = sessions.get(convId)
      if (current !== target && mcpInbound.isTaskSend(convId, mcpSend)) {
        const why = 'Não consegui enviar a tarefa: a sessão da conversa foi trocada durante o envio.'
        mcpInbound.failStart(convId, mcpSend, why)
        throw new Error(why)
      }
      if (!current) throw new Error(NO_LIVE_SESSION)
      // Parada logo depois do Enter (userStopFence.ts): não sai nem é anunciada,
      // mas a próxima mensagem leva o aviso de que esta foi cancelada.
      if (takeSendStopped(convId, messageUuid)) {
        current.noteSendStoppedEarly()
        return
      }
      // A anterior foi parada antes de chegar aqui (a tela a segurou): esta leva o aviso.
      if (stoppedBeforeSend.delete(convId)) current.noteSendStoppedEarly()
      if (observed) noteUserTurn(convId, text)
      // Saiu da fila o item de uma tarefa MCP: ela passa a `rodando`.
      mcpInbound.onAgentSend(convId, mcpSend)
      // Envio de handoff: o texto CRU casa pelo hash com o prompt registrado
      // (na_fila → enviado). Conversa que não é de handoff o tracker nem olha.
      handoffTracker.noteUserSend(convId, text)
      await current.send(finalText, images, messageUuid, takeOrigin(convId, text), messageKind)
    }
  )

  // A fila da tela só manda o próximo item quando o turno anterior acabou de fato:
  // o `result`/`error` sai ANTES do handoff (verificação do espelho) e do lease
  // solto (onTurnComplete) — e o `agent:send` não pega lease se o antigo ainda
  // está ativo. Sem sessão: na hora. Nunca rejeita; o prazo destrava a fila.
  ipcMain.handle(Channels.agentWaitTurnEnd, async (_e, convId: unknown): Promise<TurnEndWait> => {
    const session = typeof convId === 'string' ? sessions.get(convId) : undefined
    if (!session || typeof convId !== 'string') return { settled: true, reason: 'no-session' }
    const ended = (async (): Promise<'idle'> => {
      await session.waitForIdle().catch(() => undefined)
      // O onTurnComplete corre no mesmo `handoffReady`: uma volta do loop e o
      // lease solto dele já está registrado.
      await new Promise<void>((resolve) => setImmediate(resolve))
      await turnLeaseReleases.get(convId)?.catch(() => undefined)
      return 'idle'
    })()
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), TURN_END_WAIT_MS)
    })
    const reason = await Promise.race([ended, deadline])
    clearTimeout(timer)
    if (reason === 'timeout') console.warn(`[queue] turno de ${convId} não terminou em ${TURN_END_WAIT_MS} ms; a fila segue`)
    return { settled: reason !== 'timeout', reason }
  })

  // Botão "agora" da fila: a mensagem entra no turno em andamento, marcada como
  // ajuste (ver injectNow.ts). Sem turno, `ok: false` e ela segue na fila.
  ipcMain.handle(
    Channels.agentInjectNow,
    async (
      _e,
      convId: unknown,
      text: unknown,
      images?: ImageAttachment[],
      files?: FileAttachment[],
      fileRefs?: FileRefAttachment[],
      messageUuid?: unknown,
      mcpTaskId?: unknown
    ) => {
      if (typeof convId !== 'string' || typeof text !== 'string') return { ok: false }
      // O item clicado diz de qual tarefa MCP é (id); sem id, é do usuário.
      const taskId = validTaskId(mcpTaskId) ? mcpTaskId : undefined
      // Regra 1: id de tarefa que não está viva é recusado (`gone`): a tela tira
      // o item da fila e avisa — nunca entra no turno como mensagem do usuário.
      const gone = mcpInbound.refusal(convId, { text, ...(taskId ? { taskId } : {}) })
      if (gone) return { ok: false, reason: gone, gone: true }
      const session = sessions.get(convId)
      if (!session) return { ok: false }
      // Tarefa MCP de outro modelo (ou sem a config MCP na sessão viva) não entra
      // no turno em andamento: fica na fila e sai no fim dele, com a troca de
      // sessão do `agent:send`. Recusada antes de gravar qualquer anexo — pelo
      // modelo da tarefa DO ITEM clicado.
      const blocked = mcpInbound.injectBlocked(convId, taskId, liveMcpState(convId))
      if (blocked) return { ok: false, reason: blocked }
      assertStorageWritable()
      const imgs = splitImagesForNote(images)
      const toSave = [...(Array.isArray(files) ? files : []), ...imgs.toSave]
      const saved = toSave.length > 0 ? await saveAttachments(convId, toSave) : []
      const finalText = buildAttachmentNote(text, [...saved, ...imgs.refs, ...(Array.isArray(fileRefs) ? fileRefs : [])])
      // Depois do `await` dos anexos: a sessão ainda é a da conversa? Descartada
      // ou trocada no meio, nada entra (o item continua na fila).
      if (sessions.get(convId) !== session) return { ok: false }
      const uuid = typeof messageUuid === 'string' ? messageUuid : undefined
      const ok = session.injectNow(finalText, Array.isArray(images) ? images : undefined, uuid)
      // Tarefa MCP levada para dentro do turno pelo "agora": termina com ele (e,
      // se pediu o modelo, a troca por cota do turno não troca de modelo).
      if (ok && mcpInbound.onInjected(convId, taskId)) session.pinModel(true)
      return { ok }
    }
  )

  ipcMain.handle(Channels.agentInterrupt, async (_e, convId: string, opts?: unknown) => {
    // A mensagem que a tela ainda via saindo: se o main ainda a prepara, não sai mais.
    const stoppedUuid = (opts as { messageUuid?: unknown } | undefined)?.messageUuid
    if (typeof convId === 'string' && typeof stoppedUuid === 'string' && stoppedUuid.length <= 200) {
      markSendStopped(convId, stoppedUuid)
      stoppedBeforeSend.add(convId)
    }
    mcpInbound.onInterrupt(convId)
    // Implantação: o Stop do usuário deixa o prompt parado e a fila espera ele (não
    // é erro). A troca silenciosa de sessão entre turnos (`restart`) não conta.
    if ((opts as { restart?: unknown } | undefined)?.restart !== true) handoffTracker.noteStop(convId)
    const session = sessions.get(convId)
    if (session) logSession('session-stop', { convId, reason: 'stop', background: session.hasBackgroundWork() })
    return (await session?.interrupt()) ?? { stillQueued: [] }
  })

  // UMA tarefa de fundo (backgroundTaskStop.ts valida os ids): o turno e as outras seguem.
  ipcMain.handle(Channels.agentStopTask, (_e, convId: unknown, taskId: unknown) =>
    stopBackgroundTask(typeof convId === 'string' ? sessions.get(convId) : undefined, convId, taskId)
  )

  // MCP de entrada: o renderer montou o ouvinte (e carregou as conversas), ou
  // conta que uma tarefa não chegou à conversa / saiu da fila sem rodar.
  ipcMain.handle(Channels.mcpRendererReady, () => {
    fundoTelaPronta = true
    fundoMonitor?.rendererPronto()
    return mcpInbound.markRendererReady()
  })
  ipcMain.handle(Channels.mcpTaskFailed, (_e, input: unknown) => {
    const v = input as { taskId?: unknown; erro?: unknown; cancelada?: unknown } | null
    if (!v || typeof v.taskId !== 'string' || typeof v.erro !== 'string') return
    mcpInbound.onRendererReport(v.taskId, v.erro.slice(0, 1000), v.cancelada === true)
  })

  ipcMain.handle(Channels.agentSetBypass, (_e, convId: string, on: boolean) => {
    sessions.get(convId)?.setBypass(on)
    // "Permitir tudo" aprova em silêncio as permissões abertas (não as perguntas).
    handoffTracker.noteBypass(convId, on)
  })

  ipcMain.handle(Channels.agentPermissionResponse, (_e, convId: string, res: PermissionResponse) => {
    // Pergunta que não trava (questionCards.ts): fecha o cartão (PC e celular) e a
    // resposta entra no turno em andamento ou acorda o agente. Dispensar não acorda.
    if (isPerguntaLivre(res?.id) && typeof convId === 'string') {
      const { evento, texto } = responderPerguntaLivre(res)
      send(Channels.agentEvent, { convId, event: evento })
      remote.broadcast(convId, evento)
      if (texto) {
        entregarResposta(
          {
            injetar: (cid, t) => (sessions.get(cid) as { injectNow?: (text: string) => boolean } | undefined)?.injectNow?.(t) ?? false,
            acordar: (cid, t) => send(Channels.fundoRetomar, { convId: cid, texto: t })
          },
          convId,
          texto
        )
      }
      return
    }
    mcpInbound.onPermissionClosed(convId, res.id)
    sessions.get(convId)?.resolvePermission(res)
    handoffTracker.notePermission(convId, res.id, false)
  })

  ipcMain.handle(Channels.agentQuestionHold, (_e, convId: string, id: string, paused: boolean) => {
    if (typeof id !== 'string' || typeof paused !== 'boolean') return null
    return sessions.get(convId)?.holdQuestion(id, paused) ?? null
  })

  ipcMain.handle(Channels.agentDispose, (_e, convId: string) => {
    mcpInbound.onDispose(convId)
    const disposed = sessions.get(convId)
    if (disposed) logSession('session-disposed', { convId, reason: 'dispose', background: disposed.hasBackgroundWork() })
    disposed?.dispose()
    sessions.delete(convId)
    autoSessions.delete(convId)
    po.dispose(convId)
    memorista.dispose(convId)
    idleCompactor.dispose(convId)
    forgetUsedMemories(convId)
    board.dispose(convId)
    // Descarte não emite `result`/`error`: o turno que estava aberto acabou aqui.
    handoffTracker.sessionEnded(convId)
    sessionCwds.delete(convId)
    planningConversations.forget(convId)
    void releaseSessionLease(convId)
  })

  ipcMain.handle(Channels.agentRefreshUsage, async (_e, convId: string) => {
    await sessions.get(convId)?.refreshUsage()
  })

  // ---- remote control (smartfone-remote) ----
  // Persist the ON/OFF intent so the bridge auto-starts on the next launch. The
  // HTTP server itself can't survive the process exit, but the user's choice does:
  // "Ligar" → remoteEnabled = true; "Desligar" → false. App close does NOT clear it.
  ipcMain.handle(Channels.remoteStart, async () => {
    assertStorageWritable()
    const info = await remote.start()
    if (info.running) {
      await updateConfig({ remoteEnabled: true })
      relay.start() // dial the VPS broker so remote (off-LAN) access works
    }
    return info
  })
  ipcMain.handle(Channels.remoteStop, async () => {
    assertStorageWritable()
    relay.stop()
    const info = await remote.stop()
    await updateConfig({ remoteEnabled: false })
    return info
  })
  ipcMain.handle(Channels.remoteStatus, () => remote.info())
  ipcMain.handle(Channels.remoteUnpair, () => {
    remote.unpair()
    return remote.info()
  })
  // Depois de dormir ou mudar de rede o WebSocket com o broker quase sempre está
  // morto sem o SO avisar — reconecta na hora em vez de esperar o heartbeat.
  // Mesma razão para o PostgreSQL: se ele caiu enquanto o PC dormia, reabre já
  // em vez de esperar o próximo passo do backoff da reconexão automática.
  // As tarefas agendadas vencidas no sono rodam uma vez cada (tarefas/agendador.ts).
  powerMonitor.on('resume', () => {
    relay.kick()
    storageLifecycle.resumeReconnect()
    tarefasServico()?.acordar()
  })
  powerMonitor.on('unlock-screen', () => {
    relay.kick()
    storageLifecycle.resumeReconnect()
    tarefasServico()?.acordar()
  })
  ipcMain.handle(Channels.remotePublishState, (_e, state: RemoteStatePayload) => {
    remote.setState(state)
  })
  ipcMain.handle(Channels.remoteSearchReply, (_e, requestId: unknown, results: unknown) => {
    const done = pendingRemoteSearches.get(String(requestId))
    if (!done) return
    pendingRemoteSearches.delete(String(requestId))
    done(Array.isArray(results) ? (results.slice(0, 200) as RemoteSearchResult[]) : [])
  })
  ipcMain.handle(Channels.remoteBuildApk, async () => {
    const r = await buildRemoteApk(REMOTE_ROOT, (line) =>
      send(Channels.remoteBuildProgress, { line })
    ).catch((err) => ({ ok: false, message: String(err) }))
    send(Channels.remoteBuildProgress, { line: r.message, done: true, ok: r.ok })
    return r
  })

  ipcMain.handle(Channels.browserDispose, async (_e, convId: string) => {
    void disposeAndroidSession(convId)
    const b = browsers.get(convId)
    if (!b) return
    browsers.delete(convId)
    await b.close()
  })

  // "Selecionar" do composer: o elemento escolhido no Chrome do usuário vai ao chat por browserPicked.
  ipcMain.handle(Channels.browserPickElement, async () => {
    const { result, element } = await pickElementInChrome(chromeBridge())
    if (element) send(Channels.browserPicked, element)
    return result
  })
}

// Só em desenvolvimento (app não empacotado): AGENT_CODE_DEV_DATA_DIR roda uma
// instância isolada, com o userData já trocado por devDataDirBoot.ts (o
// primeiro import deste arquivo) e, por isso, com o próprio lock de instância única.
const ownsSingleInstance = !(app.isPackaged && plataforma().trocaRapidaAtualizacao && fastSwapInProgress(installRootDir())) && app.requestSingleInstanceLock()
if (!ownsSingleInstance) app.quit()
// Só em desenvolvimento: AGENT_CODE_DEV_PG_DELAY_MS atrasa toda consulta ao
// PostgreSQL (devQueryDelay.ts), para ver a tela com o banco lento.
if (!app.isPackaged && process.env.AGENT_CODE_DEV_PG_DELAY_MS) {
  const ms = configureDevQueryDelay(process.env.AGENT_CODE_DEV_PG_DELAY_MS)
  if (ms) console.warn(`[postgres] AGENT_CODE_DEV_PG_DELAY_MS: ${ms} ms de atraso em toda consulta (só desenvolvimento)`)
}
// Esquemas privilegiados só se registram antes do ready, e numa chamada SÓ (a
// segunda sobrescreveria os privilégios da primeira nos renderers): o
// agent-mockup (mesmos privilégios de registerMockupScheme) vai junto com o
// agent-preview do preview (main/preview/previewProtocol.ts).
registerPrivilegedSchemes([{ scheme: MOCKUP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }])
// Notificação do Windows: o AppUserModelID tem de ser o do atalho do instalador (appId do electron-builder).
// Na Homol, o appId dela (electron-builder.homol.yml / appVariant.ts).
if (process.platform === 'win32') app.setAppUserModelId(variantProfile().appUserModelId)

/** Os chamados do agente: a notificação do Windows e os avisos da ponte (officeCallCenter.ts). */
function setupOfficeCalls(): void {
  // Viva até o clique ou o fechar: solta, o coletor levaria o clique junto.
  const shown = new Set<Notification>()
  const center = new OfficeCallCenter({
    bridge: remote.officeCalls,
    notify: (e, onClick) => {
      if (!Notification.isSupported()) return
      const n = new Notification({ title: `${e.agente} está te chamando`, body: `${e.projeto} · ${e.titulo}${e.mensagem ? ` — ${e.mensagem}` : ''}` })
      const drop = (): void => void shown.delete(n)
      shown.add(n)
      n.on('click', () => {
        drop()
        onClick()
      })
      n.on('close', drop)
      n.on('failed', drop)
      n.show()
    },
    open: (e) => {
      revealMainWindow()
      send(Channels.officeCallOpen, { id: e.id, convId: e.convId })
    }
  })
  setOfficeCallSink((n) => void center.add(n).catch(() => undefined))
  ipcMain.handle(Channels.officeCallsState, (_e, raw) => {
    const s = parseCallsState(raw)
    if (s) center.state(s)
  })
}

/** Hook do settings.json do Claude apontando para programa que sumiu (hookHealth.ts):
 *  um aviso do Windows na abertura; o clique mostra o arquivo na pasta. */
let hookNoticeShown: Notification | null = null
function warnBrokenHooks(): void {
  const { problems, settingsPath } = checkHookHealth()
  if (!problems.length || !Notification.isSupported()) return
  authLog(`hooks quebrados em ${settingsPath}: ${problems.map((p) => p.path).join(', ')}`)
  hookNoticeShown = new Notification(hookNotice(problems, settingsPath))
  hookNoticeShown.on('click', () => shell.showItemInFolder(settingsPath))
  hookNoticeShown.show()
}

/** Traz a janela para a frente (restaura, mostra e foca). */
function revealMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// Com `--minimizado` (o cliente MCP abrindo o app), a janela não salta — a não
// ser sem conta Claude conectada, quando o usuário precisa entrar nela.
app.on('second-instance', (_event, argv) => {
  const decision = secondInstanceReveal(argv, mcpInbound.claudeReadyNow)
  if (decision === 'reveal') revealMainWindow()
  else if (decision === 'check') {
    void refreshClaudeReady()
      .then((ready) => {
        if (!ready) revealMainWindow()
      })
      .catch(() => undefined)
  }
})

// O Chromium do Playwright não viaja no instalador: é a reserva de PC sem Google
// Chrome, baixada no primeiro uso para a pasta local da máquina (browserInstall.ts).
if (app.isPackaged && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = playwrightBrowsersDir()
}

/** A pasta de configuração da máquina e a de cada conta extra: onde o Ponytail precisa estar instalado. */
function pastasDoPonytail(): string[] {
  const contas = claudeAccounts.ids().map((id) => claudeAccounts.configDirOf(id))
  return [machineConfigDir(), ...contas.filter((dir): dir is string => !!dir)]
}

app.whenReady().then(async () => {
  if (!ownsSingleInstance) return
  // Antes de qualquer segredo ser lido (servico/linuxSegredosApp.ts).
  ligarCifraBasic()
  // Marcos da abertura, na mesma trilha do `bootStage`. "Demora para abrir" é
  // uma reclamação sem conserto enquanto não se sabe QUAL etapa demora: o
  // Electron subindo, o banco (que pode estar numa pasta sincronizada) ou a
  // interface. Sem estes dois, o log só começava depois do trecho mais lento.
  const bootStarted = Date.now()
  initStore() // prepares the legacy SQLite source and cache folders before the v2 migration
  const storeReadyAt = Date.now()
  const cacheInfo = getCacheInfo()
  // A pasta de dados passou a ser local e fixa; o que a cópia da pasta antiga fez
  // (ou por que falhou) vai para o log (dataTransition.ts).
  for (const line of takeTransitionLog()) authLog(line)
  // Cofre DENTRO da pasta de dados, com a chave no próprio arquivo: é a mesma
  // unidade que o usuário move e faz backup (banco + memórias). Em userData,
  // migrar a pasta levaria a chave e deixaria as senhas para trás.
  configureSecretVault({ directory: join(cacheInfo.dir, 'vault') })
  // Frase-senha do cofre (D18): com a nuvem, o espelho só vai embrulhado; a chave
  // derivada fica neste PC selada pelo sistema (Chaveiro/DPAPI).
  configureVaultPassphrase({
    isCloud: async () =>
      storageLifecycle.status().backend === 'postgres' && sideOf((await storageLifecycle.postgresSettings()).postgresTarget) === 'nuvem',
    seal: safeStorage.isEncryptionAvailable()
      ? {
          seal: (text) => safeStorage.encryptString(text).toString('base64'),
          open: (text) => {
            try {
              return safeStorage.decryptString(Buffer.from(text, 'base64'))
            } catch {
              return null
            }
          }
        }
      : null
  })
  // Cache/log/backup de versões antigas ainda na pasta sincronizada vão para a
  // raiz local. Em segundo plano (pode ser 1 GB entre volumes); quem usa essas
  // pastas espera por `localLeftoversSettled()`.
  void relocateLocalLeftovers(cacheInfo.dir, cacheInfo.localDir).then(logLeftoverRelocation)
  // Publica "algum agente ocupado?" em disco para o relançador externo
  // (scripts/relaunch-agent-code.ps1). Vem ANTES de inicializar o armazenamento
  // de propósito: ocupação é sobre conversas, não sobre banco. Se a inicialização
  // falhar, o app fica vivo na tela de recuperação — e é exatamente aí que
  // reiniciar resolve. Publicado depois, um app nesse estado nunca escreveria o
  // arquivo e o script recusaria para sempre, sem ninguém entender por quê.
  if (appRestart) stopRestartGuardFile = startRestartGuardFile(appRestart, app.getPath('userData'))
  // Ciclo de vida das sessões em <userData>/logs/sessions.log (sessionLog.ts):
  // antes do registerIpc, que é de onde as sessões sobem.
  initSessionLog(app.getPath('userData'))
  // Travadas da tela em <userData>/logs/travadas.log (freezeLog.ts).
  initFreezeLog(app.getPath('userData'))
  // Travadas do processo principal no mesmo arquivo (perf/mainFreezeWatch.ts). O perfil
  // de CPU (quem travou) só em diagnóstico: ligá-lo também trava a janela.
  mainFreezeWatch = startMainFreezeWatch({ log: logMainFreeze, profile: process.env.AGENT_CODE_PERFIL_PRINCIPAL === '1' })
  // Tela que morre/trava e queda de GPU e outros processos filhos em
  // <userData>/logs/tela.log (rendererRecovery.ts).
  initScreenLog(app.getPath('userData'))
  app.on('child-process-gone', (_event, details) => logChildProcessGone(details))
  if (gpuModeAtBoot.level > 0) console.warn(`[gpu] nível de modo seguro em uso: ${gpuModeAtBoot.level}`)
  registerFeedbackIpc()
  // Memória do processo principal em <userData>/logs/memoria.log + perfil de heap
  // perto do teto (memoryWatch.ts): o app fechava sem aviso por estouro de heap.
  stopMemoryWatch = startMemoryWatch({ userDataDir: app.getPath('userData'), onCritical: relaunchAfterMemoryPressure })
  // Se o app cair mesmo assim (OOM, crash, OOM-killer), um vigia separado o reabre
  // (crashWatchdog.ts). Só no app instalado e na instância dona da trava.
  if (app.isPackaged && ownsSingleInstance && !devDataDir()) {
    const markClean = armCrashWatchdog({
      dir: app.getPath('userData'), pid: process.pid,
      launch: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath
    })
    // Desligar/encerrar a sessão manda sinal: é saída normal, não queda.
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
      process.once(signal, () => {
        markClean()
        app.quit()
      })
    }
  }
  // Mesma pergunta ("algum agente ocupado?"), outro consumidor: enquanto houver
  // turno vivo, o sistema não entra em suspensão por ociosidade — o Windows não
  // conta o trabalho do agente como atividade e dormia no meio da tarefa. Sai
  // do ar assim que o turno termina, e a tela continua apagando normalmente.
  // Também com tarefa agendada ativa na tomada (tarefas/acordado.ts): cada
  // interruptor vale para o seu motivo, e o brilho cai com o usuário longe.
  if (appRestart) {
    const coordinator = appRestart
    stopSleepGuard = startSleepGuard({
      blocker: powerSaveBlocker,
      isBusy: criarIsBusy({
        turnoOcupado: () => coordinator.busyNow(),
        config: () => loadConfig(),
        tarefaAtiva: () => tarefasServico()?.temAtiva() ?? false,
        naBateria: () => powerMonitor.isOnBatteryPower(),
        ociosoSegundos: () => powerMonitor.getSystemIdleTime(),
        brilho: brilhoDasTarefas
      }),
      isEnabled: () => true
    })
  }
  authLog('=== main started (new build) ===')
  // Nada de KV antes de o backend autoritativo existir. Sem isto, `kvFacade`
  // fica em "não configurado" e cai no SQLite LEGADO em silêncio — com a janela
  // abrindo antes do banco, seria config velha lida como se fosse a boa.
  configureKvRepositoryOffline()
  // Config, contas Claude e estado da tela moram no SQLite pequeno desta máquina
  // (persistence/localKvStore.ts): lidos com o banco de pé ou não. Na 1ª abertura
  // depois da atualização, essas chaves esperam a cópia única que vem do banco.
  configureLocalKvStore(new LocalKvStore(join(machineLocalDir(), 'config.db')))
  holdLocalKvUntilSeeded()
  // O diário da fila de gravação (fechamento anterior com banco fora do ar) volta
  // como pendente ANTES de a tela ler conversas: a leitura já vem com ele por cima.
  const journaled = await conversationQueue.restoreJournal().catch((error: unknown) => {
    console.error('[fila] diário ilegível:', error)
    return 0
  })
  if (journaled) authLog(`fila de gravação: ${journaled} conversa(s) do diário para reaplicar`)
  const outboxJournaled = await outboxQueue.restoreJournal().catch((error: unknown) => {
    console.error('[fila de espera] diário ilegível:', error)
    return 0
  })
  if (outboxJournaled) authLog(`fila de espera: ${outboxJournaled} conversa(s) do diário para reaplicar`)
  // A JANELA VEM ANTES DO BANCO, de propósito. O backend autoritativo pode ser um
  // PostgreSQL remoto: conectar, migrar e ler leva segundos numa rede boa — e numa
  // ruim pode simplesmente não voltar. Com a ordem antiga, qualquer tropeço aqui
  // (uma leitura pendurada, uma exceção antes de `createWindow`) deixava o processo
  // vivo e SEM JANELA NENHUMA: nada na tela, nada para clicar, nada para entender.
  // Agora a interface sobe primeiro e acompanha o estado da persistência pelo
  // `storageStatusChanged` — que por isso é assinado antes de `initialize()`.
  registerIpc()
  // Só na instância isolada de teste com AGENT_CODE_DEV_HOOKS=1 (devHooks.ts): a
  // ferramenta da nuvem sem conversa chamando (a guarda vale para todas).
  installDevHooks({
    cloudTool: (input) => storageSwitch.cloudToolWithoutCaller(input),
    putSecret: async (name, value) => secretSink()?.put(name, value),
    // A ponte do celular só local: sem o relay para o broker (que é do app instalado) e sem gravar a config.
    startPhoneBridge: () => remote.start(),
    escolherMemorias: async (texto) => {
      const dir = getCacheInfo().memoriesDir
      if (!dir) return null
      const inicio = Date.now()
      const linhas: string[] = []
      // A IA de mentira responde "nenhuma" na hora, sem conta nem modelo.
      const ia: MemoryQuery = async function* () {
        yield { type: 'assistant', message: { content: [{ type: 'text', text: '{"usar": []}' }] } }
      }
      const r = await selectMemoriesWithBuscaNova(dir, texto, { query: ia, sonnet: async () => null, log: (l) => linhas.push(l) })
      return { ms: Date.now() - inicio, relPaths: r?.relPaths ?? null, log: linhas }
    },
    // Como o `emit` da sessão: a tela recebe tudo; o celular, menos os deltas de entrada e o turn-start.
    agentEvent: (convId, event) => {
      const chat = event as ChatEvent
      send(Channels.agentEvent, { convId, event: chat })
      if (chat.kind !== 'tool-input-delta' && chat.kind !== 'turn-start') remote.broadcast(convId, chat)
    }
  })
  // O vigia do git começa a checar (a cada 15 s, só pastas com pendência aberta).
  poCommitWatch.start()
  // O vigia dos 30 min da fila do projeto (plano parado com outro esperando).
  projectQueue.start()
  // Fora do registerIpc (que os testes chamam sem Electron): protocolo exige o app pronto.
  officeMockup = setupOfficeMockup({ handle: (channel, handler) => ipcMain.handle(channel, handler) })
  // Aba Preview: agent-preview:// (partição do <webview> e sessão padrão) + permissões.
  setupPreviewProtocol()
  setupOfficeCalls()
  warnBrokenHooks()
  // Tarefas agendadas e avisos (tarefas/appWiring.ts): agendador, aviso no Windows, MCP `avisos`.
  setupTarefasApp({
    repository: () => (storageLifecycle.canMutate() ? storageLifecycle.repository() : null),
    instalacao: () => storageLifecycle.status().installationId,
    executarMonitor: (t, ctx) => executarRodadaMonitor(t, ctx, { ferramentas: ferramentasDaRodada, log: authLog }),
    notificacao: { isSupported: () => Notification.isSupported(), create: (opcoes) => new Notification(opcoes) },
    revelarJanela: revealMainWindow,
    send,
    // Pela ponte do app: o celular pede as mesmas ações (POST /api/ipc, shared/remoteIpc.ts).
    handle: (channel, fn) => appIpc.handle(channel, fn),
    // O monitor bateu: UMA linha compacta na conversa (tela e celular), fora do histórico do modelo.
    mensagem: (m) => {
      const { convId, ...resto } = m
      const event: ChatEvent = { kind: 'tarefa-aviso', id: randomUUID(), ...resto }
      send(Channels.agentEvent, { convId, event })
      remote.broadcast(convId, event)
    },
    // PC em uso → Windows; parado ou bloqueado → push no celular pelo broker (tarefas/destinoCelular.ts).
    ...ligarAvisoCelular({ pairing: remotePairing, push: (req) => relay.push(req), powerMonitor, handle: (channel, fn) => appIpc.handle(channel, fn), log: authLog }),
    log: authLog
  })
  // Trabalho em segundo plano (fundo/): registro em arquivo local deste PC; o vigia
  // acorda a conversa pela tela (mesma fila do composer) quando parou ou terminou.
  const fundo = createFundoStore(join(app.getPath('userData'), 'trabalhos-fundo.json'))
  configureFundoRuntime(fundo)
  fundoMonitor = createFundoMonitor({
    store: fundo,
    acordar: (convId, texto) => send(Channels.fundoRetomar, { convId, texto }),
    // Turno em andamento: o vigia adia (sem sessão viva = livre; a tela sobe a sessão).
    ocupada: (convId) => (sessions.get(convId) as { isTurnActive?: () => boolean } | undefined)?.isTurnActive?.() ?? false,
    notificar: (convId, titulo, mensagem) => tarefasServico()?.notificarAgora(convId, titulo, mensagem),
    // Tarefa do SDK parada depois de o agente ser acordado: o aviso com "Parar" no chat (PC e celular).
    alertar: (t, mensagem) => {
      if (!t.sdk) return
      const event: ChatEvent = { kind: 'fundo-alerta', id: randomUUID(), taskId: t.sdk.taskId, titulo: t.titulo, texto: mensagem }
      send(Channels.agentEvent, { convId: t.convId, event })
      remote.broadcast(t.convId, event)
    },
    ...esperaFundoDeTeste(process.env.AGENT_CODE_DEV_FUNDO_ESPERA_MS),
    log: (l) => console.log(l)
  })
  fundoMonitor.iniciar()
  if (fundoTelaPronta) fundoMonitor.rendererPronto()
  // Avisos de handoff em tempo real (decisão sozinha, ATENÇÃO, fila): toast no
  // app e, pela ponte, no celular pareado (handoffTracking/handoffNotices.ts).
  onHandoffNotice((notice) => {
    send(Channels.handoffNotice, notice)
    remote.handoffNotices.notice(notice)
  })
  // ChatGPT plan usage read off the Codex proxy responses. Account-level, so it
  // is not tied to any conversation: the renderer routes `rate-limit` events
  // straight into its global usage state without looking at `convId`.
  onCodexRateLimit((limits) => {
    for (const status of limits) {
      send(Channels.agentEvent, { convId: 'codex', event: { kind: 'rate-limit', limits: status } })
    }
  })
  // Queda: descarta só a sessão que, com o turno terminado, ainda está sem banco.
  // Volta: renova os leases e dispara o reparo do espelho (sessionStorageRecovery.ts).
  // Se outro dispositivo assumiu na queda, a renovação volta
  // LEASE_HELD_BY_OTHER_DEVICE e o `onLost` do keeper encerra a sessão.
  const sessionStorageRecovery = createSessionStorageRecovery({
    sessions,
    currentState: () => storageLifecycle.status().state,
    forget: (convId) => {
      autoSessions.delete(convId)
      void releaseSessionLease(convId)
    },
    renewLeases: () => {
      for (const keeper of sessionLeases.values()) void keeper.renewNow()
    }
  })
  storageLifecycle.subscribe((status) => {
    send(Channels.storageStatusChanged, status)
    sessionStorageRecovery(status)
    // Boot com o banco offline pula a carga da config; quando ele volta, carrega
    // aqui (idempotente depois do sucesso) e avisa o renderer pelo mesmo evento
    // de config alterada que ele já trata, para reler os interruptores.
    const ready = status.state === 'postgres-ready' || status.state === 'sqlite-ready'
    // Banco de volta (ou trocado): o que esperava na fila de gravação sai já.
    if (status.state === 'postgres-ready') void cloudSync.start().catch((error) => console.error('[sync-nuvem] início falhou:', error))
    if (ready) {
      conversationQueue.kick()
      telemetryQueue.kick()
      contextHistoryQueue.kick()
      outboxQueue.kick()
      // Releitura das tarefas agendadas (as vencidas rodam uma vez).
      tarefasServico()?.acordar()
    }
    // Abriu sem banco na 1ª vez depois da atualização: a cópia única para o
    // SQLite local acontece agora, e a config é relida dela.
    if (ready && storageLifecycle.canMutate() && !localKvSeeded()) {
      void seedLocalKvFromRepository()
        .then(async (seeded) => {
          if (!seeded) return
          await reloadConfigPersistence()
          send(Channels.storageChanged, [{ changeId: 'config-loaded', entity: 'device-kv', entityId: 'config.loaded' }])
        })
        .catch((error) => authLog(`local kv seed failed: ${error instanceof Error ? error.message : String(error)}`))
    }
    if (ready && storageLifecycle.canMutate() && !isConfigLoaded()) {
      void initializeConfigPersistence()
        .then(() =>
          send(Channels.storageChanged, [{ changeId: 'config-loaded', entity: 'device-kv', entityId: 'config.loaded' }])
        )
        .catch((error) => authLog(`config load on storage ready failed: ${error instanceof Error ? error.message : String(error)}`))
    }
  })
  storageLifecycle.subscribeChanges((changes) => {
    cloudSync.nudge()
    void (async () => {
      if (changes.some((change) => change.entity.endsWith('-kv') && change.entityId.startsWith('config.'))) {
        // Falha no reload não pode segurar o lote: as mudanças de conversa que
        // vieram junto ainda precisam chegar ao renderer.
        await reloadConfigPersistence().catch((error: unknown) => {
          authLog(`config reload failed: ${error instanceof Error ? error.message : String(error)}`)
        })
      }
      if (changes.some((change) => change.entity.endsWith('-kv') && change.entityId === 'codexAuth')) {
        await initializeCodexAuthPersistence()
      }
      // Conversa com gravação na fila não é sobrescrita pelo feed (a tela vence,
      // como sempre); a Central é mesclada por dono na própria tela.
      const forwarded = changes.filter(
        (change) => change.entity !== 'conversation' || change.entityId === CENTRAL_ID || !conversationQueue.isPending(change.entityId)
      )
      if (forwarded.length) send(Channels.storageChanged, forwarded)
    })().catch((error) => {
      authLog(`change feed apply failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  })
  const startMinimized = wantsMinimized(process.argv)
  createWindow(startMinimized)
  // MCP de entrada: no boot, sem esperar janela, banco nem login. Porta ocupada
  // na faixa inteira só fica no log — o resto do app segue.
  void mcpInbound.start().catch((error) => {
    console.error(`[mcp-inbound] não subiu: ${error instanceof Error ? error.message : String(error)}`)
  })
  // Leitura do login para o `GET /agent-code` (e para o `--minimizado`: sem
  // conta, a janela vem para a frente). Renovada de tempos em tempos, porque o
  // usuário pode entrar/sair da conta com o app aberto.
  void refreshClaudeReady()
    .then((ready) => {
      if (!ready && startMinimized) revealMainWindow()
    })
    .catch(() => undefined)
  setInterval(() => void refreshClaudeReady().catch(() => undefined), 60_000).unref()
  authLog(
    `boot electron: ${Math.round(process.uptime() * 1000) - (Date.now() - bootStarted)}ms; ` +
      `boot store: ${storeReadyAt - bootStarted}ms; boot janela: ${Date.now() - bootStarted}ms`
  )
  try {
    await bootStage('storage', () =>
      storageLifecycle.initialize({
        location: cacheInfo,
        userDataDir: app.getPath('userData'),
        secureStorage: safeStorage,
        appVersion: app.getVersion(),
        localPostgres
      })
    )
    if (storageLifecycle.canMutate() && !localKvSeeded()) await bootStage('local-kv', () => seedLocalKvFromRepository())
  } finally {
    // Sem banco agora, a cópia fica para quando ele voltar (assinatura acima).
    releaseLocalKv()
  }
  // Linux: o modo serviço foi desligado — os logins voltam ao chaveiro, se ele estiver aberto.
  await voltaDosSegredosNoBoot(pastaServico, segredosLinux, authLog).catch((error) => authLog(`modo serviço: volta dos logins falhou (${String(error)})`))
  const storageAvailable = storageLifecycle.canMutate()
  // Uma restauração que o app não terminou (fechado no meio): volta ao estado de antes.
  await bootStage('restauracao', () =>
    recoverRestore({
      dataDir: () => getCacheInfo().dir,
      localDir: () => getCacheInfo().localDir,
      userDataDir: () => app.getPath('userData'),
      database: async () => {
        const active = await storageLifecycle.activeSide()
        return active ? { draft: active.draft } : null
      },
      log: (line) => authLog(line)
    }).catch((error: unknown) => authLog(`restauração: recuperação na abertura falhou: ${String(error)}`))
  )
  // Do SQLite local: carrega com o banco fora do ar também.
  await bootStage('config', () => initializeConfigPersistence())
  // Recursivo em disco (e a pasta de dados pode estar no OneDrive): no worker de
  // skills, sem esperar; a primeira sessão entra na mesma fila e vê o cache
  // pronto. Depois da config: os kits de skills (skillKits.ts) seguem os
  // interruptores dela.
  void syncAppSkills(cacheInfo.dir, activeSkillKits(loadConfig()))
  // Índice das memórias aquecido em segundo plano (memory/memoryFileCache.ts):
  // sem isto, o primeiro envio lê a pasta inteira de forma síncrona.
  void warmMemoryFileCache(cacheInfo.memoriesDir).catch(() => undefined)
  // Ponytail (modo dev enxuto) instalado sozinho na máquina e em cada conta; falha em silêncio e tenta na
  // próxima abertura (plugins/ponytail.ts). Fora do caminho da janela: nada espera por isto.
  // Desligado nas Configurações (`ponytailLigado`): não instala; quem liga de novo pede a instalação pelo botão.
  void Promise.all([claudeAccounts.ensureLoaded(), ensureConfigLoaded()])
    .then(() => (loadConfig().ponytailLigado === false ? undefined : garantirPonytailEmTudo(pastasDoPonytail(), rodarCliEmbutido)))
    .catch((error) => console.warn('[ponytail] instalação automática parou:', (error as Error).message))
  if (storageAvailable) {
    await bootStage('codex-auth', () => initializeCodexAuthPersistence())
    // Migrou levando só o banco? O cofre é reconstruído do espelho. Precisa do
    // banco pronto, por isso não fica junto do configureSecretVault.
    const restored = await bootStage('vault', () => restoreVault())
    if (restored === 'restored') console.log('[vault] cofre restaurado do banco')
    if (restored === 'failed') console.error('[vault] falha ao restaurar o cofre do banco')
    if (restored === 'needs-passphrase') authLog('[vault] o cofre da nuvem está protegido por frase-senha: digite-a em Configurações › Cofre')
  }
  // Contas Claude: conta só na pasta volta à lista; pasta/login que sumiu é
  // recriado da cópia cifrada no banco. Em segundo plano (accounts/accountSync.ts).
  startAccountSync()
  // A persistência já está pronta (ou já falhou de forma conhecida): só agora a
  // interface pode ler config e conversas sem tomar STORAGE_OFFLINE.
  send(Channels.storageStatusChanged, storageLifecycle.status())
  // Atualização automática: primeira verificação 30 s depois de janela e banco
  // prontos, depois de hora em hora (appUpdate/appUpdateService.ts).
  appUpdateService().start()
  // A abertura seguinte a um "Atualizar agora": concluiu ou não (installMarker.ts).
  const previousInstall = readAndClearInstallMarker(updateMarkerPath())
  if (previousInstall) updateLog(describeInstallOutcome(previousInstall, app.getVersion()))
  // Índice da Central (lê todas as conversas) aquecido em segundo plano, alguns
  // segundos depois: a 1ª mensagem da Central não espera essa carga.
  if (storageAvailable) centralIpc?.prewarm()
  // Export DIÁRIO — e o arquivo do dia é o gate. `readExportSnapshot()` baixa
  // TODA conversa (payload inteiro) do backend autoritativo; com PostgreSQL
  // remoto isso são dezenas de MB pela internet, e rodava a cada abertura do
  // app mesmo com o arquivo de hoje já gravado. Agora só baixa quando há
  // export a fazer, e nunca na frente da janela: `void`, não `await`.
  // Na raiz local: é um snapshot inteiro (dezenas de MB) por dia, não algo para
  // a pasta sincronizada.
  if (storageAvailable && !existsSync(dailyParquetPath(cacheInfo.localDir))) {
    // Leitura no main (E/S), codificação num worker_thread, e o fechamento do app
    // cancela em vez de esperar (parquetExport.ts).
    parquetExport = startDailyParquetExport({
      cacheDir: cacheInfo.localDir,
      memoryDir: cacheInfo.memoriesDir,
      readSnapshot: () => storageLifecycle.repository().readExportSnapshot(),
      log: (line) => authLog(line)
    })
  }
  // Backup em arquivo (diário + dados parados), um pouco depois de a janela
  // assentar. Substitui o pg_dump diário: os .dump antigos continuam na lista
  // ("Backups antigos"), mas nenhum novo é gerado sozinho.
  void backupService.init().then(() => backupService.start())
  // Runs outside every chat session. The cheap transcript mtime gate happens
  // before any agent is started, and the persisted timestamp keeps it daily.
  // Na instância isolada de teste (AGENT_CODE_DEV_DATA_DIR) fica desligado: banco
  // novo = curadoria na hora, sobre as transcrições REAIS de ~/.claude/projects e
  // com a conta Claude logada na máquina.
  if (storageAvailable && !devDataDir()) stopMemoryCurator = await startMemoryCuratorScheduler()
  // O bibliotecário (organiza as memórias de hora em hora). Diferente do curador, roda
  // também na cópia de teste: é lá que ele é provado, e nasce em simulação.
  if (storageAvailable) {
    definirPastaModelos(join(getCacheInfo().localDir, 'modelos'))
    configurarRegistroDecisoes(join(getCacheInfo().localDir, 'decisoes'), app.getVersion())
    // Busca de memórias pronta antes da 1ª mensagem: sem isto, a 1ª esperava o download (470 MB) e caía no Sonnet.
    setTimeout(() => {
      const dir = getCacheInfo().memoriesDir
      if (dir) aquecerBusca(dir)
    }, 15_000).unref?.()
    const bibliotecario = iniciarBibliotecario({
      config: () => loadConfig().memorista ?? DEFAULT_CONFIG.memorista,
      dadosDir: app.getPath('userData'),
      log: (line) => console.log(line)
    })
    stopBibliotecario = bibliotecario.parar
    agendaBibliotecario = bibliotecario.agenda
  }
  // Devolve à fila a tarefa cujo executor morreu. É a primeira regra do time
  // que roda fora do modelo: quem some no meio do trabalho pode ser justamente
  // o supervisor, então não dá para depender de alguém perceber e agir.
  if (storageAvailable) stopTaskReaper = startTaskReaper(undefined, (line) => console.log(line))
  // A sessão de handoff que morre calada não manda evento: a varredura marca o
  // envio parado e grava o tempo ativo de quem está rodando.
  if (storageAvailable) {
    stopHandoffSweep = startHandoffSweep(
      {
        loadKnown: () => handoffTracker.loadKnown(),
        // O Scrum Master olha depois de o tempo ativo ser gravado; sem segurar a próxima passada.
        sweep: async () => {
          const outcome = await handoffTracker.sweep()
          void scrumMaster.onSweep()
          return outcome
        }
      },
      undefined,
      (line) => console.log(line)
    )
  }
  // Ponte do Chrome do usuário: precisa da config (token) já carregada.
  if (storageAvailable) void startChromeBridge((status) => send(Channels.chromeBridgeStatusChanged, status))
  // Re-arm the LAN remote bridge if the user had it ON before closing the app, so
  // a paired phone reconnects on its own (the fixed token is already persisted).
  if (storageAvailable && loadConfig().remoteEnabled) {
    void remote
      .start()
      .then(() => relay.start())
      .catch(() => {
        /* no LAN / port busy — the user can re-open the panel and try again */
      })
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  windowsControl.stop()
  stopChromeBridge()
  suporteCanais?.fechar()
  for (const b of browsers.values()) void b.close()
  browsers.clear()
  void disposeAllAndroidSessions()
  for (const s of sessions.values()) s.dispose()
  sessions.clear()
  planningIpc?.close()
  relay.stop()
  void remote.stop()
  void mcpInbound.stop()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  quitRequested = true
  // Sessão de suporte remoto aberta: avisa o relay já, enquanto o banco fecha.
  suporteCanais?.fechar()
  // Fechar o app com a atualização agendada cancela o agendamento, sem instalar.
  appRestart?.releaseHold()
  // Antes de fechar o banco: sem sync nem nova tentativa da lista de contas depois.
  stopAccountSync()
  if (!quitReady) {
    event.preventDefault()
    if (mainWindow && !mainWindow.isDestroyed()) {
      requestRendererCloseFlush()
    } else {
      void closeStorageForQuit()
        .then(() => {
          quitReady = true
          app.quit()
        })
        .catch((error) => console.error('[storage] failed to close before quit:', error))
    }
    return
  }
  windowsControl.stop()
  // O motor de voz local (Kokoro/Parakeet num utilityProcess) pode ter o modelo
  // na GPU: fechar o app sem pará-lo deixaria VRAM presa.
  void stopVoice()
  // O cálculo de sentido das memórias (embeddings) também roda num utilityProcess.
  stopEmbedHost()
  pararThreadDaBusca()
  stopMemoryCurator?.()
  stopMemoryCurator = null
  stopBibliotecario?.()
  stopBibliotecario = agendaBibliotecario = null
  stopTaskReaper?.()
  stopTaskReaper = null
  stopHandoffSweep?.()
  stopHandoffSweep = null
  stopRestartGuardFile?.()
  stopRestartGuardFile = null
  stopSleepGuard?.()
  stopSleepGuard = null
  // A tela volta ao brilho de antes das tarefas.
  brilhoDasTarefas.restaurarAoSair()
  stopMemoryWatch?.()
  stopMemoryWatch = null
  // Sem checagem de atualização no meio do fechamento.
  appUpdate?.stop()
  planningIpc?.close()
  centralIpc?.dispose()
})
