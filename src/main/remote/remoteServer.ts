import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat, readFile } from 'node:fs/promises'
import { hostname, networkInterfaces } from 'node:os'
import { createSocket } from 'node:dgram'
import { randomBytes } from 'node:crypto'
import { basename, extname, join, normalize, sep } from 'node:path'
import { canonicalPath, downloadablesFromEvent, downloadablesFromMessages } from '../downloadAllowlist'
import { variantProfile } from '../appVariant'
import { OfficeCallsBridge } from './officeCallsBridge'
import { HandoffNoticeBridge } from './handoffNoticeBridge'
import { servePlanningRoute } from './planningBridge'
import { answerAppIpc, appIpcEventLine, type AppIpcBridge } from './appIpcBridge'
import { isRemoteIpcEventChannel } from '../../shared/remoteIpc'
import { RemoteConversationStore, type RemoteMessageSource } from './remoteConversations'
import { centralPage, conversationPage } from './remotePagination'
import { serveProjectIcon } from './projectIconRoute'
import { serveGitSignals } from './gitSignalsRoute'
import { parseStopTaskBody } from '../backgroundTaskStop'
import { apkInfo } from './apkInfo'
import { detailsByIds, historyPage, historyWindow, lightenMessages } from './remoteHistory'
import type { RemoteSearchResult } from '../../shared/remoteSearch'
import { CENTRAL_ID, parseCentralChoose, parseReplyTo, type RemoteCentralChoose } from '../../shared/central'
import type {
  ChatEvent,
  FileAttachment,
  ImageAttachment,
  PermissionResponse,
  RemoteConversationAction,
  RemoteEtapasProgress,
  RemoteInfo,
  RemotePairedDevice,
  RemoteStatePayload
} from '../../shared/ipc'
import type { ProjectColorMap } from '../../shared/projectColor'

/**
 * LAN bridge that lets a phone drive the same Claude Code sessions running on
 * the PC: the phone POSTs commands (forwarded to the renderer, which dispatches
 * them into the matching conversation) and receives live agent events over SSE.
 *
 * Network-only for now (same Wi‑Fi). The transport is deliberately plain HTTP +
 * Server‑Sent Events (no native deps) so a broker/relay can replace it later
 * without touching the rest of the app.
 */

export interface RemoteServerDeps {
  /** A phone sent a command — dispatch it into its conversation (phone → PC → agent). */
  /** `replyTo` (só na Central): id da entrada respondida, já validado aqui. */
  onInbound: (convId: string, text: string, images?: ImageAttachment[], files?: FileAttachment[], replyTo?: string) => void
  /** A phone asked to stop the running turn of a conversation. */
  onInterrupt?: (convId: string) => void
  /** O celular parou UMA tarefa de fundo (ids já validados); true se o SDK aceitou. */
  onStopTask?: (convId: string, taskId: string) => Promise<boolean>
  /** A phone toggled a per-conversation mode (fast). */
  onSetMode?: (convId: string, mode: 'fast', on: boolean) => void
  /** A phone managed conversations: create in a project, rename, delete. */
  onConversationAction?: (action: RemoteConversationAction) => void
  /** Subpasta nova de sandbox para o "+" do Sandbox no celular (main/sandbox.ts). */
  createSandboxDir?: () => Promise<{ path: string } | { error: string }>
  /** Read / persist the single paired phone (per installation, never synced). */
  loadPairedDevice?: () => RemotePairedDevice | null
  savePairedDevice?: (device: RemotePairedDevice | null) => void
  /** Absolute path to the built APK served at /download (may not exist yet). */
  apkPath: () => string
  /** Absolute path to the bundled web client served at /app (browser fallback). */
  wwwDir: () => string
  /** Called whenever the connected‑phone count changes (for the PC UI). */
  onClientsChanged?: (info: RemoteInfo) => void
  /** Read the persisted pairing token (empty if none yet — one is generated and saved). */
  loadToken?: () => string
  /** Persist a freshly generated pairing token so it stays fixed across sessions. */
  saveToken?: (token: string) => void | Promise<void>
  /** Transcribe phone audio (WebM/Ogg Opus, WAV…) on the PC with the configured local engine. */
  transcribe?: (audioBase64: string, mimeType: string) => Promise<string>
  /** Vocabulário de reforço do ditado: vai ao celular, que corrige com ele a transcrição feita no aparelho. */
  vocabulary?: () => readonly string[]
  /** Synthesize raw answer text on the PC (local Kokoro, configured voice and speed). */
  tts?: (text: string, opts?: { treated?: boolean }) => Promise<{ base64: string; mimeType: string }>
  /** Split a raw answer into treated, playable pieces (the phone plays them in sequence). */
  ttsParts?: (text: string) => string[]
  /** A phone toggled the global "Permitir tudo" switch — apply it on the PC. */
  onSetSkipPerms?: (on: boolean) => void
  /** A phone asked to change a conversation's model/effort — apply it on the PC. */
  onSetModel?: (convId: string, model?: string, effort?: string) => void
  /** A phone asked to retry or cancel a suspended turn. */
  onRecoveryAction?: (convId: string, action: 'retry' | 'cancel') => void
  /** A phone answered a pending permission/AskUserQuestion request — resolve it
   *  the same way the desktop IPC handler does. */
  onPermissionResponse?: (convId: string, res: PermissionResponse) => void
  /** A phone answered "Para onde vai?" of a Central request (body already validated). */
  onCentralChoose?: (choice: RemoteCentralChoose) => void
  /** Os arquivos 3D do Escritório (resources/office-agents: <nome>.glb / .bin), para o escritório do celular. */
  officeAgentFile?: (name: string) => Promise<Uint8Array | null>
  /** Cor fixa dos projetos já resolvida (síncrono; o que falta é detectado em segundo plano). */
  projectColors?: (cwds: string[]) => ProjectColorMap
  /** As tarefas agendadas visíveis (a bolinha e o selo do celular), em `tarefas` do /api/state. */
  tarefas?: () => readonly unknown[]
  /** De onde vêm as mensagens (histórico, perguntas, downloads): o instantâneo da fila
   *  de gravação e o banco — a tela não manda mais mensagens (remoteConversations.ts). */
  messageSource?: RemoteMessageSource
  /** O placar das etapas do plano de uma conversa de handoff (síncrono, do cache do main;
   *  undefined = sem placar ou ainda carregando): vai em `etapas` de cada conversa do /api/state. */
  etapasOf?: (convId: string) => RemoteEtapasProgress | undefined
  /** Busca nas perguntas do usuário, feita pela tela (tem tudo carregado) só quando pedida. */
  search?: (q: string) => Promise<RemoteSearchResult[]>
  /** Onde escutar (padrão: todas as interfaces, para o celular na rede). A instância de
   *  teste usa só o loopback: nada de aviso do firewall. */
  host?: () => string
  /** A primeira porta tentada (padrão: a do perfil). A instância de teste usa outra faixa:
   *  no Windows ela dividiria a porta com o app instalado (127.0.0.1 × 0.0.0.0) e um
   *  pedido local cairia no app errado. */
  firstPort?: () => number
  /** Os canais do Quadro/SM que o celular chama no POST /api/ipc (appIpcBridge.ts). */
  appIpc?: Pick<AppIpcBridge, 'invoke'>
}

/** 8765 no app principal; 8785 na variante Homol (appVariant.ts) — +20 de folga cada. */
const DEFAULT_PORT = variantProfile().remotePort
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

const PRIVATE_IPV4 = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/
/** Virtual/host‑only adapters (emulador, WSL, Hyper‑V, VirtualBox, VMware, Docker…). */
const VIRTUAL_IFACE = /(vethernet|virtualbox|vmware|hyper-v|loopback|wsl|docker|vethernet \(default switch\)|vmnet|nat|tunnel|tap|tailscale|zerotier|radmin|hamachi)/i

/** Source IPv4 the OS would use to reach the internet — picks the iface with the default route. */
function routedLanIp(): Promise<string> {
  return new Promise((resolve) => {
    const sock = createSocket('udp4')
    const done = (ip: string): void => {
      try {
        sock.close()
      } catch {
        /* already closed */
      }
      resolve(ip)
    }
    sock.once('error', () => done(''))
    // No packet is actually sent — connect() just makes the kernel resolve the source address.
    try {
      sock.connect(53, '8.8.8.8', () => {
        try {
          done(sock.address().address || '')
        } catch {
          done('')
        }
      })
    } catch {
      done('')
    }
    setTimeout(() => done(''), 500)
  })
}

/** Fallback scan: first non‑internal private IPv4, skipping known virtual adapters. */
function scanLanIp(): string {
  const ifaces = networkInterfaces()
  const real: string[] = []
  const virt: string[] = []
  for (const [name, list] of Object.entries(ifaces)) {
    const isVirtual = VIRTUAL_IFACE.test(name)
    for (const ni of list ?? []) {
      if (ni.family !== 'IPv4' || ni.internal) continue
      ;(isVirtual ? virt : real).push(ni.address)
    }
  }
  const pick = (arr: string[]): string | undefined => arr.find((a) => PRIVATE_IPV4.test(a))
  return pick(real) ?? real[0] ?? pick(virt) ?? virt[0] ?? ''
}

/** Best‑effort LAN IPv4: route‑based first (most reliable with virtual adapters), then iface scan. */
async function lanIp(): Promise<string> {
  const routed = await routedLanIp()
  if (routed && !routed.startsWith('127.')) return routed
  return scanLanIp()
}

export class RemoteServer {
  private server: Server | null = null
  private port = DEFAULT_PORT
  private token = ''
  private ip = ''
  /** O estado leve das conversas que a tela publica; as mensagens vêm da fila/banco. */
  private readonly store: RemoteConversationStore
  private clients = new Set<ServerResponse>()
  /** Os chamados do escritório (officeCallsBridge.ts): o aviso a cada celular e a lista dos abertos a quem conecta. */
  readonly officeCalls = new OfficeCallsBridge((line) => {
    for (const c of this.clients) c.write(line)
  })
  /** Os avisos de handoff (handoffNoticeBridge.ts): toast em cada celular conectado. */
  readonly handoffNotices = new HandoffNoticeBridge((line) => {
    for (const c of this.clients) c.write(line)
  })

  /** Um aviso do main (board:changed, scrum:changed) a cada celular conectado. */
  appIpcEvent(channel: string, payload: unknown): void {
    if (!isRemoteIpcEventChannel(channel)) return
    const line = appIpcEventLine(channel, payload)
    for (const c of this.clients) c.write(line)
  }
  private keepAlive: ReturnType<typeof setInterval> | null = null
  /** Whether the PC is connected to the VPS broker (set by the RelayClient). */
  private relayConnected = false
  private relayState: RemoteInfo['relayState'] = 'off'
  /** The one phone paired with this PC (null = none yet; first phone to call pairs). */
  private pairedDevice: RemotePairedDevice | null = null
  /** Phone id explicitly unpaired from the PC UI; barred from implicit re-pairing. */
  private unpairedId: string | null = null
  /** Downloadable paths seen live via `broadcast()`, independent of `setState()`.
   *  `setState()` comes from the renderer (a round-trip after it processes the
   *  same event), so a phone that taps "Baixar" the instant the button appears
   *  could 403 before that round-trip lands — this set closes that race by
   *  authorizing the path the moment the event is teed to the phone, in main,
   *  with no renderer dependency. Additive across the server's lifetime (never
   *  cleared): once a file is offered, it stays downloadable. */
  private liveDownloadable = new Set<string>()

  constructor(private readonly deps: RemoteServerDeps) {
    this.store = new RemoteConversationStore(deps.messageSource, deps.etapasOf)
  }

  info(): RemoteInfo {
    const running = this.server !== null
    return {
      running,
      ip: this.ip,
      port: this.port,
      token: this.token,
      clients: this.clients.size,
      relayConnected: this.relayConnected,
      relayState: this.relayState,
      pairedDevice: this.pairedDevice ?? undefined,
      url: running && this.ip ? `http://${this.ip}:${this.port}/?token=${this.token}` : ''
    }
  }

  /** Update broker-connection status (from the RelayClient) and notify the UI. */
  setRelayConnected(connected: boolean, state?: RemoteInfo['relayState']): void {
    const nextState = state ?? (connected ? 'connected' : 'connecting')
    if (this.relayConnected === connected && this.relayState === nextState) return
    this.relayConnected = connected
    this.relayState = nextState
    this.deps.onClientsChanged?.(this.info())
  }

  /** Forget the paired phone: the next phone to scan the QR becomes the one.
   *  The old phone keeps polling every few seconds, so it would silently
   *  re-pair itself through the implicit first-caller rule — remember its id and
   *  refuse it until an explicit `/api/pair` (a new QR scan) happens. */
  unpair(): void {
    this.unpairedId = this.pairedDevice?.id ?? null
    this.setPaired(null)
    for (const c of this.clients) c.end()
    this.clients.clear()
    this.notifyClients()
  }

  private setPaired(device: RemotePairedDevice | null): void {
    this.pairedDevice = device
    this.deps.savePairedDevice?.(device)
  }

  /** Start listening (idempotent — returns current info if already running). */
  async start(): Promise<RemoteInfo> {
    if (this.server) return this.info()
    this.ip = await lanIp()
    // Fixed token: reuse the persisted one so a paired phone stays paired across
    // restarts and reinstalls; generate + save once on first ever start. The
    // pre-0.1.135 format (32 hex) went to the broker's access log in the URL, so it
    // is replaced exactly once by a `v2` token, which then stays fixed.
    const saved = this.deps.loadToken?.() ?? ''
    if (saved && !/^[0-9a-f]{32}$/.test(saved)) {
      this.token = saved
    } else {
      this.token = `v2${randomBytes(16).toString('hex')}`
      await this.deps.saveToken?.(this.token)
    }
    this.pairedDevice = this.deps.loadPairedDevice?.() ?? null
    const server = createServer((req, res) => {
      this.handle(req, res).catch((err) => {
        if (!res.headersSent) res.writeHead(500)
        res.end(`internal error: ${String(err)}`)
      })
    })
    await listenWithFallback(server, this.deps.firstPort?.() ?? DEFAULT_PORT, 20, this.deps.host?.() ?? '0.0.0.0').then((p) => (this.port = p))
    this.server = server
    // Comment pings keep proxies/Android from dropping idle SSE connections.
    this.keepAlive = setInterval(() => {
      for (const c of this.clients) c.write(': ping\n\n')
    }, 25_000)
    this.notifyClients() // flips the PC UI to "ligada"
    return this.info()
  }

  async stop(): Promise<RemoteInfo> {
    if (this.keepAlive) clearInterval(this.keepAlive)
    this.keepAlive = null
    for (const c of this.clients) c.end()
    this.clients.clear()
    const server = this.server
    this.server = null
    if (server) await new Promise<void>((r) => server.close(() => r()))
    this.notifyClients()
    return this.info()
  }

  /** Push a live agent event to every connected phone (tee from the main process). */
  broadcast(convId: string, event: ChatEvent): void {
    this.trackDownloadable(event)
    if (!this.clients.size) return
    const line = `data: ${JSON.stringify({ convId, event })}\n\n`
    for (const c of this.clients) c.write(line)
  }

  /** Mirrors `downloadablePaths()`'s two sources, but runs synchronously as each
   *  event is teed to the phone — no renderer round-trip in the loop. */
  private trackDownloadable(event: ChatEvent): void {
    for (const p of downloadablesFromEvent(event)) this.liveDownloadable.add(canonicalPath(p))
  }

  /** O estado que a tela publica: a lista inteira ou só o que mudou (`delta`). */
  setState(state: RemoteStatePayload): void {
    this.store.apply(state)
  }

  /** Há celular ligado agora (SSE aberto): sem ele, a tela nem publica. */
  hasClients(): boolean {
    return this.clients.size > 0
  }

  // ---- internals ----

  private notifyClients(): void {
    this.deps.onClientsChanged?.(this.info())
  }

  private authed(_req: IncomingMessage, url: URL): boolean {
    return url.searchParams.get('token') === this.token && this.token !== ''
  }

  /**
   * One phone per PC. Every /api call carries the phone's device id (`dev`).
   *  - no phone paired yet → the first one to call becomes the paired phone;
   *  - same id → ok;
   *  - different id → 409 (`another-device`), except `POST /api/pair`, which is
   *    the explicit act of scanning the QR / typing the address and TAKES OVER.
   * Calls without `dev` (older clients, tests) are still accepted.
   */
  private deviceAllowed(url: URL, path: string, method: string | undefined): 'ok' | 'another-device' {
    const dev = (url.searchParams.get('dev') ?? '').trim()
    if (!dev) return 'ok'
    if (path === '/api/pair' && method === 'POST') return 'ok'
    if (!this.pairedDevice) {
      if (dev === this.unpairedId) return 'another-device'
      this.setPaired({ id: dev, name: (url.searchParams.get('devname') ?? '').trim() || 'celular', pairedAt: Date.now() })
      this.notifyClients()
      return 'ok'
    }
    return this.pairedDevice.id === dev ? 'ok' : 'another-device'
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const path = url.pathname

    // Permissive CORS so the Capacitor WebView (custom scheme origin) can call us.
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    // Public (no token) — reachable straight from a scanned QR / browser.
    if (path === '/' || path === '') return this.serveLanding(res)
    if (path === '/download') return this.serveApk(res)
    if (path === '/app' || path.startsWith('/app/')) return this.serveWww(path, res)

    // API (token required).
    if (path.startsWith('/api/')) {
      if (!this.authed(req, url)) {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'token inválido' }))
        return
      }
      if (this.deviceAllowed(url, path, req.method) === 'another-device') {
        res.writeHead(409, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'another-device', pairedName: this.pairedDevice?.name ?? 'outro celular' }))
        return
      }
      if (path === '/api/state' || path === '/api/conversations' || path === '/api/central') {
        try {
          if (path === '/api/state') return this.serveState(url, res)
          return sendJson(res, 200, path === '/api/central' ? centralPage(this.store, url) : conversationPage(this.store, url))
        } catch {
          return sendJson(res, 400, { error: 'paginação inválida' })
        }
      }
      if (path === '/api/pair' && req.method === 'POST') return this.servePair(req, url, res)
      if (path === '/api/interrupt' && req.method === 'POST') return this.serveInterrupt(req, res)
      if (path === '/api/stop-task' && req.method === 'POST') return this.serveStopTask(req, res)
      if (path === '/api/set-mode' && req.method === 'POST') return this.serveSetMode(req, res)
      if (path === '/api/conversation' && req.method === 'POST') return this.serveConversationAction(req, res)
      if (path === '/api/skip-perms' && req.method === 'POST') return this.serveSetSkipPerms(req, res)
      if (path === '/api/set-model' && req.method === 'POST') return this.serveSetModel(req, res)
      if (path === '/api/recovery' && req.method === 'POST') return this.serveRecovery(req, res)
      if (path === '/api/permission-respond' && req.method === 'POST') return this.servePermissionRespond(req, res)
      if (path === '/api/central-choose' && req.method === 'POST') return this.serveCentralChoose(req, res)
      if (path === '/api/ipc' && req.method === 'POST') return this.serveAppIpc(req, res)
      if (path === '/api/search') return this.serveSearch(url, res)
      if (path === '/api/questions') {
        const id = url.searchParams.get('conv') ?? ''
        if (!id || id.length > 200) return sendJson(res, 400, { error: 'conversa inválida' })
        const c = this.store.get(id)
        if (!c) return sendJson(res, 404, { error: 'conversa não encontrada' })
        if (!await this.store.messages(id)) return sendJson(res, 503, { error: 'banco indisponível' })
        return sendJson(res, 200, { questions: this.store.summaries([c])[0]?.questions ?? [] })
      }
      if (path === '/api/history') return this.serveHistory(url, res)
      if (path === '/api/history-window') return this.serveHistoryWindow(url, res)
      if (path === '/api/history-details') return this.serveHistoryDetails(url, res)
      if (path === '/api/app-update') return void apkInfo(this.deps.apkPath()).then((i) => sendJson(res, 200, i))
      if (path === '/api/events') return this.serveEvents(req, res)
      if (path === '/api/send' && req.method === 'POST') return this.serveSend(req, res)
      if (path === '/api/transcribe' && req.method === 'POST') return this.serveTranscribe(req, res)
      if (path === '/api/tts' && req.method === 'POST') return this.serveTts(req, res)
      if (path === '/api/tts-parts' && req.method === 'POST') return this.serveTtsParts(req, res)
      if (path === '/api/file') return this.serveFile(url, res)
      if (path === '/api/office-agent') return this.serveOfficeAgent(url, res)
      if (path === '/api/project-icon') return serveProjectIcon(url, res, [...(this.store.global('projects') ?? []), ...this.store.list().map((c) => c.cwd)])
      if (path === '/api/git-signals') return serveGitSignals(url, res, [...(this.store.global('projects') ?? []), ...this.store.list().map((c) => c.cwd)])
      if (path.startsWith('/api/planning/')) {
        const state: RemoteStatePayload = { conversations: this.store.list(), projects: this.store.global('projects') }
        return servePlanningRoute(path, req, url, res, { state, onConversationAction: this.deps.onConversationAction })
      }
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'rota desconhecida' }))
      return
    }

    res.writeHead(404)
    res.end('not found')
  }

  private serveLanding(res: ServerResponse): void {
    const i = this.info()
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(landingHtml(i))
  }

  private async serveApk(res: ServerResponse): Promise<void> {
    const apk = this.deps.apkPath()
    try {
      const s = await stat(apk)
      res.writeHead(200, {
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Length': String(s.size),
        'Content-Disposition': `attachment; filename="${basename(apk)}"`
      })
      createReadStream(apk).pipe(res)
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        '<h1>APK ainda não gerado</h1><p>No PC, abra o painel "📱 Android" e clique em ' +
          '"Gerar APK". Enquanto isso, você pode usar o cliente web em <a href="/app/">/app</a>.</p>'
      )
    }
  }

  private async serveWww(path: string, res: ServerResponse): Promise<void> {
    const rel = path === '/app' || path === '/app/' ? 'index.html' : path.slice('/app/'.length)
    const dir = this.deps.wwwDir()
    const target = normalize(join(dir, rel))
    // Path‑traversal guard: resolved file must stay inside wwwDir.
    if (!target.startsWith(normalize(dir) + sep) && target !== normalize(join(dir, 'index.html'))) {
      res.writeHead(403)
      res.end('forbidden')
      return
    }
    try {
      const body = await readFile(target)
      res.writeHead(200, { 'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream' })
      res.end(body)
    } catch {
      res.writeHead(404)
      res.end('not found')
    }
  }

  /**
   * Stream a file the agent created so a phone can download it. Only paths that
   * actually appear as a written file in the current conversation snapshot are
   * allowed — this is the path‑traversal guard (no arbitrary disk reads).
   */
  /** Um modelo/animação do Escritório (quem lê valida o nome: só <nome>.glb|.bin da pasta). */
  private async serveOfficeAgent(url: URL, res: ServerResponse): Promise<void> {
    const data = await (this.deps.officeAgentFile?.(url.searchParams.get('name') ?? '') ?? Promise.resolve(null)).catch(() => null)
    if (!data) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('arquivo do escritório não encontrado')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.byteLength), 'Cache-Control': 'private, max-age=86400' })
    res.end(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
  }

  private async serveFile(url: URL, res: ServerResponse): Promise<void> {
    const requested = url.searchParams.get('path') ?? ''
    if (!requested || !this.downloadablePaths().has(canonicalPath(requested))) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('arquivo não disponível para download')
      return
    }
    try {
      const s = await stat(requested)
      if (!s.isFile()) throw new Error('not a file')
      const name = requested.split(/[\\/]+/).pop() || 'arquivo'
      res.writeHead(200, {
        'Content-Type': MIME[extname(requested).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': String(s.size),
        'Content-Disposition': `attachment; filename="${name.replace(/"/g, '')}"`
      })
      createReadStream(requested).pipe(res)
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('arquivo não encontrado')
    }
  }

  /**
   * Allowlist of downloadable files:
   *  - paths tracked live via `broadcast()` (see `liveDownloadable` — covers a
   *    phone tapping "Baixar" the instant the button appears, before the
   *    renderer's `setState()` round-trip lands), plus
   *  - deliverables the agent *created* via `Write` (APK/zip/PDF/image…), and
   *  - any file the agent explicitly exposed with a `[[download:PATH]]` marker
   *    in its text (e.g. a built APK located after a Gradle build) — both from
   *    the renderer's conversation snapshot, which also covers files from
   *    conversations resumed/reloaded without going through `broadcast()` here.
   * Everything else (source/config edits) stays non‑downloadable.
   */
  private downloadablePaths(): Set<string> {
    const out = new Set<string>(this.liveDownloadable)
    for (const p of this.store.downloadables()) out.add(canonicalPath(p))
    return out
  }

  /** As mensagens que o celular vai ver também passam a poder ser baixadas — mesmo
   *  que a conversa saia da memória depois (a lista do banco é pequena). */
  private allowDownloadsIn(messages: readonly unknown[]): void {
    for (const p of downloadablesFromMessages(messages as unknown[])) this.liveDownloadable.add(canonicalPath(p))
  }

  /** Cor fixa de cada projeto das conversas e da lista de projetos (só as já resolvidas). */
  private projectColors(): ProjectColorMap {
    if (!this.deps.projectColors) return {}
    const cwds = new Set<string>(this.store.global('projects') ?? [])
    for (const c of this.store.list()) if (c.cwd) cwds.add(c.cwd)
    try {
      return this.deps.projectColors([...cwds])
    } catch {
      return {}
    }
  }

  /** A lista do ditado; a ponte não cai por ela (sem lista, o celular segue com a última que guardou). */
  private vocabulary(): readonly string[] {
    try {
      return this.deps.vocabulary?.() ?? []
    } catch {
      return []
    }
  }

  private serveState(url: URL, res: ServerResponse): void {
    // Só o celular novo pede `paged=1`; app antigo continua recebendo o catálogo completo.
    const page = url.searchParams.get('paged') === '1' ? conversationPage(this.store, url) : { conversations: this.store.summaries() }
    // `voiceReady` tells the phone whether to show the mic/listen buttons. Voice
    // runs on the PC with local engines — no key — so it's on whenever wired.
    const voiceReady = Boolean(this.deps.transcribe && this.deps.tts)
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(
      JSON.stringify({
        ...page,
        voiceReady,
        vocabulary: this.vocabulary(),
        skipPerms: this.store.global('skipPerms') ?? false,
        models: this.store.global('models') ?? [],
        modelEffort: this.store.global('modelEffort') ?? {},
        effortLabels: this.store.global('effortLabels') ?? {},
        usage: this.store.global('usage') ?? {},
        projects: this.store.global('projects') ?? [],
        projectColors: this.projectColors(),
        tarefas: this.tarefas(),
        pairedDevice: this.pairedDevice ?? null,
        relayState: this.relayState,
        // The phone's default name for this PC ("filial").
        pcName: hostname()
      })
    )
  }

  /** As tarefas do agendador; sem o gancho ou com erro, a lista vazia (o /api/state não cai por elas). */
  private tarefas(): readonly unknown[] {
    try {
      return this.deps.tarefas?.() ?? []
    } catch {
      return []
    }
  }

  /** Phone → PC: explicit pairing (QR scan / manual connect). Takes over from any
   *  previously paired phone — the scan is the user's intent. */
  private async servePair(req: IncomingMessage, url: URL, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let deviceId = ''
    let name = ''
    try {
      const j = JSON.parse(body || '{}') as { deviceId?: string; name?: string }
      deviceId = String(j.deviceId ?? '').trim()
      name = String(j.name ?? '').trim()
    } catch {
      /* fall through */
    }
    deviceId = deviceId || (url.searchParams.get('dev') ?? '').trim()
    if (!deviceId) return sendJson(res, 400, { ok: false, error: 'deviceId obrigatório' })
    const replaced = this.pairedDevice && this.pairedDevice.id !== deviceId ? this.pairedDevice.name : null
    this.unpairedId = null
    this.setPaired({ id: deviceId, name: name || 'celular', pairedAt: Date.now() })
    if (replaced) {
      // The old phone's event stream is closed so it notices right away (its next
      // call gets 409 and it shows "another phone paired").
      for (const c of this.clients) c.end()
      this.clients.clear()
    }
    this.notifyClients()
    sendJson(res, 200, { ok: true, replaced })
  }

  private async serveInterrupt(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let convId = ''
    try {
      convId = String((JSON.parse(body ?? '') as { convId?: string }).convId ?? '').trim()
    } catch {
      /* fall through */
    }
    if (!convId) return sendJson(res, 400, { ok: false, error: 'convId obrigatório' })
    this.deps.onInterrupt?.(convId)
    sendJson(res, 200, { ok: true })
  }

  /** Celular → PC: parar UMA tarefa de fundo (backgroundTaskStop.ts valida); `ok` diz se o SDK aceitou. */
  private async serveStopTask(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const target = parseStopTaskBody(await readBody(req))
    if (!target) return sendJson(res, 400, { ok: false, error: 'convId e taskId são obrigatórios' })
    const ok = (await this.deps.onStopTask?.(target.convId, target.taskId).catch(() => false)) ?? false
    sendJson(res, 200, { ok })
  }

  private async serveSetMode(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let convId = ''
    let mode: 'fast' | null = null
    let on = false
    try {
      const j = JSON.parse(body ?? '') as { convId?: string; mode?: string; on?: boolean }
      convId = String(j.convId ?? '').trim()
      mode = j.mode === 'fast' ? j.mode : null
      on = !!j.on
    } catch {
      /* fall through */
    }
    if (!convId || !mode) return sendJson(res, 400, { ok: false, error: 'convId e mode (fast) são obrigatórios' })
    this.deps.onSetMode?.(convId, mode, on)
    // Optimistic echo (same idea as set-model); the renderer's publish confirms.
    this.store.patch(convId, { fastMode: on })
    sendJson(res, 200, { ok: true })
  }

  private async serveConversationAction(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let j: { type?: string; cwd?: string; convId?: string; title?: string; sandbox?: boolean; suggestId?: string; choice?: string } = {}
    try {
      j = (JSON.parse(body ?? 'null') as typeof j | null) ?? {}
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON inválido' })
    }
    const convId = String(j.convId ?? '').trim()
    let action: RemoteConversationAction | null = null
    if (j.type === 'create' && j.sandbox === true) {
      // "+" do Sandbox: como no PC, cada conversa nasce numa subpasta nova (o PC cria).
      const made = (await this.deps.createSandboxDir?.()) ?? { error: 'sandbox indisponível neste PC' }
      if ('error' in made) return sendJson(res, 500, { ok: false, error: made.error })
      action = { type: 'create', cwd: made.path, convId: `c-${randomBytes(6).toString('hex')}` }
    } else if (j.type === 'create') {
      const cwd = String(j.cwd ?? '').trim()
      if (!cwd) return sendJson(res, 400, { ok: false, error: 'cwd obrigatório' })
      // Only folders the desktop already knows: the phone can't pick arbitrary paths.
      const known = new Set<string>([...(this.store.global('projects') ?? []), ...this.store.list().map((c) => c.cwd)])
      if (!known.has(cwd)) return sendJson(res, 400, { ok: false, error: 'projeto desconhecido' })
      action = { type: 'create', cwd, convId: `c-${randomBytes(6).toString('hex')}` }
    } else if (j.type === 'rename') {
      const title = String(j.title ?? '').trim()
      if (!convId || !title) return sendJson(res, 400, { ok: false, error: 'convId e title são obrigatórios' })
      action = { type: 'rename', convId, title }
    } else if (j.type === 'delete') {
      if (!convId) return sendJson(res, 400, { ok: false, error: 'convId obrigatório' })
      action = { type: 'delete', convId }
    } else if (j.type === 'plan-suggest') {
      // "Planejar" / "Fazer aqui" do cartão de sugestão: o PC confere se o cartão existe.
      const suggestId = String(j.suggestId ?? '').trim()
      if (!convId || !suggestId || suggestId.length > 200 || (j.choice !== 'plan' && j.choice !== 'here')) {
        return sendJson(res, 400, { ok: false, error: 'convId, suggestId e choice (plan|here) são obrigatórios' })
      }
      action = { type: 'plan-suggest', convId, suggestId, choice: j.choice }
    }
    if (!action) return sendJson(res, 400, { ok: false, error: 'type inválido' })
    this.deps.onConversationAction?.(action)
    sendJson(res, 200, action.type === 'create' ? { ok: true, convId: action.convId, cwd: action.cwd } : { ok: true, convId })
  }

  /** Phone → PC: change a conversation's model and/or reasoning effort. */
  private async serveSetModel(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let convId = ''
    let model: string | undefined
    let effort: string | undefined
    try {
      const j = JSON.parse(body ?? '') as { convId?: string; model?: string; effort?: string }
      convId = (j.convId ?? '').trim()
      model = typeof j.model === 'string' && j.model.trim() ? j.model.trim() : undefined
      effort = typeof j.effort === 'string' && j.effort.trim() ? j.effort.trim() : undefined
    } catch {
      /* fall through to validation */
    }
    if (!convId || (!model && !effort)) {
      return sendJson(res, 400, { ok: false, error: 'convId e (model ou effort) são obrigatórios' })
    }
    this.deps.onSetModel?.(convId, model, effort)
    // Optimistic echo on the snapshot so the phone's next /api/state already
    // reflects the change (the renderer's own publish will confirm it).
    this.store.patch(convId, { ...(model ? { model } : {}), ...(effort ? { effort } : {}) })
    sendJson(res, 200, { ok: true })
  }

  private async serveRecovery(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    try {
      const data = JSON.parse(body ?? '') as { convId?: string; action?: string }
      const convId = String(data.convId ?? '').trim()
      const action = data.action === 'retry' || data.action === 'cancel' ? data.action : null
      if (!convId || !action) return sendJson(res, 400, { ok: false, error: 'convId/action inválidos' })
      this.deps.onRecoveryAction?.(convId, action)
      return sendJson(res, 200, { ok: true })
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON inválido' })
    }
  }

  /** Phone → PC: answer a pending permission/AskUserQuestion request (the one
   *  published on the conversation snapshot as `permission`). Resolves the SAME
   *  way the desktop's IPC handler does — the agent can't tell who answered. */
  private async servePermissionRespond(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    try {
      const data = JSON.parse(body ?? '') as {
        convId?: string
        id?: string
        behavior?: string
        always?: boolean
        message?: string
        answers?: PermissionResponse['answers']
      }
      const convId = String(data.convId ?? '').trim()
      const id = String(data.id ?? '').trim()
      const behavior = data.behavior === 'allow' || data.behavior === 'deny' ? data.behavior : null
      if (!convId || !id || !behavior) {
        return sendJson(res, 400, { ok: false, error: 'convId/id/behavior inválidos' })
      }
      this.deps.onPermissionResponse?.(convId, {
        id,
        behavior,
        always: !!data.always,
        message: typeof data.message === 'string' ? data.message : undefined,
        answers: Array.isArray(data.answers) ? data.answers : undefined
      })
      return sendJson(res, 200, { ok: true })
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON inválido' })
    }
  }

  /** Phone → PC: "Para onde vai?" of a Central request. The body is checked here, at
   *  the boundary (`{ entryId: 1..100 chars, option: integer 0..20 }`), before it
   *  reaches the renderer — which looks the request up and ignores a stale pick. */
  private async serveCentralChoose(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let data: unknown
    try {
      data = JSON.parse(body ?? '')
    } catch {
      return sendJson(res, 400, { ok: false, error: 'JSON inválido' })
    }
    const choice = parseCentralChoose(data)
    if (!choice) return sendJson(res, 400, { ok: false, error: 'entryId (1–100) e option (inteiro 0–20) são obrigatórios' })
    this.deps.onCentralChoose?.({ entryId: choice.entryId, option: choice.option })
    sendJson(res, 200, { ok: true })
  }

  /** Phone → PC: flip the global "Permitir tudo" (skip permissions) switch. */
  private async serveSetSkipPerms(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let on = false
    try {
      on = !!(JSON.parse(body ?? '') as { on?: boolean }).on
    } catch {
      /* fall through to default */
    }
    this.deps.onSetSkipPerms?.(on)
    // Reflect it immediately so the phone's UI doesn't wait for the next publish.
    this.store.setGlobal('skipPerms', on)
    sendJson(res, 200, { ok: true, skipPerms: on })
  }

  /** Phone → PC speech-to-text: receives recorded audio, returns the transcript.
   *  The phone records; the PC transcribes with the engine chosen in Settings. */
  private async serveTranscribe(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.deps.transcribe) return sendJson(res, 503, { ok: false, error: 'voice-unavailable' })
    const body = await readBody(req)
    let audioBase64 = ''
    let mimeType = ''
    try {
      const j = JSON.parse(body ?? '') as { audioBase64?: string; mimeType?: string }
      audioBase64 = String(j.audioBase64 ?? '')
      mimeType = String(j.mimeType ?? '')
    } catch {
      /* fall through to validation */
    }
    if (!audioBase64) return sendJson(res, 400, { ok: false, error: 'áudio vazio' })
    try {
      const text = await this.deps.transcribe(audioBase64, mimeType)
      sendJson(res, 200, { ok: true, text })
    } catch (err) {
      // 200 with an error field so the phone can show a friendly message.
      sendJson(res, 200, { ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  }

  /** Phone → PC text-to-speech: receives raw answer text, returns a base64 WAV
   *  already at the configured speed (play it at rate 1). */
  private async serveTts(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.deps.tts) return sendJson(res, 503, { ok: false, error: 'voice-unavailable' })
    const { text, treated } = await readTextField(req)
    if (!text) return sendJson(res, 400, { ok: false, error: 'texto vazio' })
    try {
      const { base64, mimeType } = await this.deps.tts(text, { treated })
      sendJson(res, 200, { ok: true, audioBase64: base64, mimeType })
    } catch (err) {
      sendJson(res, 200, { ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  }

  /** Phone → PC: split an answer into treated pieces for /api/tts, so a long
   *  answer starts playing after the first short piece. */
  private async serveTtsParts(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.deps.ttsParts) return sendJson(res, 503, { ok: false, error: 'voice-unavailable' })
    const { text } = await readTextField(req)
    if (!text) return sendJson(res, 400, { ok: false, error: 'texto vazio' })
    sendJson(res, 200, { ok: true, parts: this.deps.ttsParts(text) })
  }

  /**
   * O histórico de UMA conversa vai ao celular em páginas (as últimas `limit`,
   * padrão 50; `before=<id>` traz as anteriores) e LEVE: o texto do agente inteiro,
   * mas a entrada/resultado das ferramentas e o pensamento cortados e marcados
   * `light` — o celular pede o detalhe inteiro em `/api/history-details` só quando
   * o usuário expande a resposta (remoteHistory.ts).
   */
  private async serveHistory(url: URL, res: ServerResponse): Promise<void> {
    const id = url.searchParams.get('conv') ?? ''
    const all = await this.store.messages(id)
    // O banco não respondeu: na hora, sem segurar o celular (ele tenta de novo).
    if (!all) return sendJson(res, 503, { messages: [], error: 'banco indisponível' })
    const page = historyPage(all, { limit: url.searchParams.get('limit'), before: url.searchParams.get('before') })
    this.allowDownloadsIn(page.messages)
    // `full=1`: inteiras (a Central lê as ações de um turno e já as mostra abertas).
    const messages = url.searchParams.get('full') === '1' ? page.messages : lightenMessages(page.messages)
    sendJson(res, 200, { messages, hasOlder: page.hasOlder })
  }

  /** Small history slice centered on a selected question from the lightweight index (também leve). */
  private async serveHistoryWindow(url: URL, res: ServerResponse): Promise<void> {
    const convId = url.searchParams.get('conv') ?? ''
    const messageId = url.searchParams.get('message') ?? ''
    const all = await this.store.messages(convId)
    if (!all) return sendJson(res, 503, { messages: [], error: 'banco indisponível' })
    const window = historyWindow(all, messageId)
    if (!window) return sendJson(res, 404, { messages: [], error: 'mensagem não encontrada' })
    this.allowDownloadsIn(window.messages)
    const messages = url.searchParams.get('full') === '1' ? window.messages : lightenMessages(window.messages)
    return sendJson(res, 200, { ...window, messages })
  }

  /** As mensagens INTEIRAS de alguns ids (`ids=a,b,c`): o detalhe de uma resposta que o usuário abriu. */
  private async serveHistoryDetails(url: URL, res: ServerResponse): Promise<void> {
    const convId = url.searchParams.get('conv') ?? ''
    const ids = (url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    if (!ids.length) return sendJson(res, 400, { messages: [], error: 'ids obrigatórios' })
    const all = await this.store.messages(convId)
    if (!all) return sendJson(res, 503, { messages: [], error: 'banco indisponível' })
    const messages = detailsByIds(all, ids)
    this.allowDownloadsIn(messages)
    sendJson(res, 200, { messages })
  }

  /** Full-text search over the USER's own prompts across every conversation: the
   *  renderer has them all loaded and answers just the results; without it, the
   *  titles plus the conversations whose messages are at hand here. Most-recent first. */
  private async serveSearch(url: URL, res: ServerResponse): Promise<void> {
    const q = (url.searchParams.get('q') ?? '').trim()
    if (!q) return sendJson(res, 200, { results: [] })
    const results = this.deps.search ? await this.deps.search(q).catch(() => this.store.search(q)) : this.store.search(q)
    sendJson(res, 200, { results })
  }

  private serveEvents(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    })
    res.write('retry: 3000\n\n')
    const calls = this.officeCalls.hello()
    if (calls) res.write(calls)
    this.clients.add(res)
    this.notifyClients()
    req.on('close', () => {
      this.clients.delete(res)
      this.notifyClients()
    })
  }

  /** A entrada `id` da Central publicada pode ser respondida (tem destino e é deste PC). */
  private isReplyable(id: string): boolean {
    const central = this.store.get(CENTRAL_ID)?.central
    const entries = Array.isArray(central?.entries) ? central.entries : []
    return entries.some(
      (e) =>
        !!e &&
        e.id === id &&
        (e.kind === 'request' || e.kind === 'reply') &&
        !!e.anchor?.convId &&
        !e.foreign &&
        (e.kind === 'reply' || e.state === 'delivered')
    )
  }

  private async serveSend(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readBody(req)
    let convId = ''
    let text = ''
    let images: ImageAttachment[] = []
    let files: FileAttachment[] = []
    let replyTo: string | null | undefined
    if (body === null) return sendJson(res, 413, { error: 'mensagem grande demais (limite de 24 MB)' })
    try {
      const j = JSON.parse(body ?? '') as { convId?: string; text?: string; images?: ImageAttachment[]; files?: FileAttachment[]; replyTo?: unknown }
      convId = (j.convId ?? '').trim()
      text = (j.text ?? '').trim()
      images = sanitizeImages(j.images)
      files = sanitizeFiles(j.files)
      replyTo = parseReplyTo(j.replyTo)
    } catch {
      /* fall through to validation */
    }
    if (!convId || (!text && images.length === 0 && files.length === 0)) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'convId e (text, imagem ou arquivo) são obrigatórios' }))
      return
    }
    // Resposta a uma mensagem da Central: id 1..100 de uma entrada respondível do
    // retrato publicado (entregue/resposta, com destino, deste PC). Fora disso → 400.
    if (replyTo === null) return sendJson(res, 400, { error: 'replyTo inválido (texto de 1 a 100 caracteres)' })
    if (replyTo !== undefined && (convId !== CENTRAL_ID || !this.isReplyable(replyTo))) {
      return sendJson(res, 400, { error: 'mensagem respondida não encontrada na Central' })
    }
    if (replyTo) this.deps.onInbound(convId, text, images, files, replyTo)
    else this.deps.onInbound(convId, text, images, files)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  }

  /** POST /api/ipc: o Quadro e o SM no celular; a lógica mora em appIpcBridge.ts. */
  private async serveAppIpc(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const bridge = this.deps.appIpc
    const answer = await answerAppIpc(await readBody(req), (channel, args) => (bridge ? bridge.invoke(channel, args) : Promise.resolve(null)))
    sendJson(res, answer.status, answer.body)
  }
}

/** Write a JSON response with the given status. */
function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

/** Read at most ~24MB of a request body as a string (images travel as base64).
 *  Resolves `null` when the cap is hit — a truncated JSON would otherwise fail
 *  as a confusing 400 instead of a clear 413. */
/** `{ text, treated }` of a JSON body; text trimmed, '' when absent or malformed.
 *  `treated` = the text already came from /api/tts-parts (skip the Markdown cleanup). */
async function readTextField(req: IncomingMessage): Promise<{ text: string; treated: boolean }> {
  const body = await readBody(req)
  try {
    const j = JSON.parse(body ?? '') as { text?: unknown; treated?: unknown }
    return { text: String(j.text ?? '').trim(), treated: j.treated === true }
  } catch {
    return { text: '', treated: false }
  }
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    let data = ''
    let overflow = false
    req.on('data', (chunk: Buffer) => {
      if (overflow) return
      data += chunk.toString()
      if (data.length > 25_165_824) {
        // Keep draining (don't destroy the socket) so the 413 the caller writes
        // can actually reach the client — destroying would kill the response too.
        overflow = true
        data = ''
        resolve(null)
      }
    })
    req.on('end', () => resolve(overflow ? null : data))
    req.on('error', () => resolve(overflow ? null : data))
  })
}

/** Validate/limit non-image attachments from a phone (name + base64 payload). */
function sanitizeFiles(input: unknown): FileAttachment[] {
  if (!Array.isArray(input)) return []
  return input
    .filter(
      (x): x is FileAttachment =>
        !!x &&
        typeof (x as FileAttachment).name === 'string' &&
        typeof (x as FileAttachment).mediaType === 'string' &&
        typeof (x as FileAttachment).data === 'string' &&
        (x as FileAttachment).data.length > 0
    )
    .slice(0, 8)
    .map((x) => ({
      name: x.name,
      mediaType: x.mediaType,
      data: x.data,
      size: Number.isFinite(x.size) && x.size > 0 ? x.size : Math.floor((x.data.length * 3) / 4)
    }))
}

/** Validate/limit attachments from a phone: keep well-formed image blocks only. */
function sanitizeImages(input: unknown): ImageAttachment[] {
  if (!Array.isArray(input)) return []
  return input
    .filter(
      (x): x is ImageAttachment =>
        !!x &&
        typeof (x as ImageAttachment).mediaType === 'string' &&
        /^image\//.test((x as ImageAttachment).mediaType) &&
        typeof (x as ImageAttachment).data === 'string' &&
        (x as ImageAttachment).data.length > 0
    )
    .slice(0, 8)
    .map((x) => ({ mediaType: x.mediaType, data: x.data }))
}

/** Try `start`, then start+1, … up to `attempts` times. */
function listenWithFallback(server: Server, start: number, attempts: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let port = start
    let tries = 0
    const tryListen = (): void => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && tries < attempts) {
          tries++
          port++
          setImmediate(tryListen)
        } else reject(err)
      })
      server.listen(port, host, () => resolve(port))
    }
    tryListen()
  })
}

function landingHtml(i: RemoteInfo): string {
  const conn = i.ip ? `${i.ip}:${i.port}` : `(rede não detectada):${i.port}`
  return `<!doctype html><html lang="pt-br"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Code · Remoto</title>
<style>
  :root { color-scheme: dark; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #1f1e1d; color: #e8e6e3;
    margin: 0; padding: 24px; line-height: 1.5; }
  .card { max-width: 460px; margin: 0 auto; background: #262624; border: 1px solid #3a3835;
    border-radius: 14px; padding: 22px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p { color: #b9b6b1; font-size: 14px; }
  code { background: #1a1917; padding: 2px 7px; border-radius: 6px; color: #e8e6e3; }
  .btn { display: block; text-align: center; text-decoration: none; background: #c96442;
    color: #fff; padding: 13px; border-radius: 10px; font-weight: 600; margin: 16px 0 10px; }
  .alt { display:block; text-align:center; color:#c96442; text-decoration:none; font-size:14px; }
  .kv { background:#1a1917; border-radius:10px; padding:12px; margin-top:14px; font-size:13px; }
</style></head>
<body><div class="card">
  <h1>📱 Agent Code — Controle remoto</h1>
  <p>Instale o app para enviar comandos ao Claude Code rodando no seu PC.</p>
  <a class="btn" href="/download">⬇️ Baixar APK</a>
  <a class="alt" href="/app/?token=${i.token}">ou abrir o cliente web agora →</a>
  <div class="kv">
    <div>Endereço: <code>${conn}</code></div>
    <div>Token: <code>${i.token}</code></div>
  </div>
  <p style="margin-top:14px">Depois de instalar, abra o app e cole o endereço e o token acima
  (ou escaneie o QR exibido no PC). O celular precisa estar na <b>mesma rede Wi‑Fi</b>.</p>
</div></body></html>`
}
