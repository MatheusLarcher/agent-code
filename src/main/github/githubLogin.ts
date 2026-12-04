import type { GithubLoginState, GithubStatus } from '../../shared/github'
import type { ChromeCaller } from '../chromeBridge/tools'
import { autoAuthorize, type AutoResult } from './autoAuthorize'
import {
  DeviceFlowError, fetchGithubUser, pollForToken, requestDeviceCode, type FetchLike, type PollOutcome
} from './deviceFlow'
import { clearGithubAuth, loadGithubAuth, saveGithubAuth, type GithubAuth } from './githubAuthStore'

/**
 * A sessão de "Conectar GitHub": uma por vez, no processo principal. Pede o
 * código, tenta autorizar sozinho pelo Chrome (se der) e consulta o GitHub até
 * o token sair. A tela acompanha pelo evento `loginChanged`; o token fica aqui.
 */

/**
 * Client ID do OAuth App "Agent Code" (público, sem segredo; Device Flow
 * ligado, token sem expiração). A variável troca o ID para testes.
 */
export const DEFAULT_GITHUB_CLIENT_ID = 'Ov23liVHKAxj1HaislLd'

export function githubClientId(env: NodeJS.ProcessEnv = process.env): string {
  return (env.AGENT_CODE_GITHUB_CLIENT_ID ?? '').trim() || DEFAULT_GITHUB_CLIENT_ID
}

export interface LoginDeps {
  clientId: () => string
  fetchFn: FetchLike
  /** Ponte do Chrome só quando o controle está ligado; null = caminho manual. */
  autoBridge: () => ChromeCaller | null
  emit: (state: GithubLoginState) => void
  load?: () => Promise<GithubAuth | null>
  save?: (auth: GithubAuth) => Promise<void>
  clear?: () => Promise<void>
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  now?: () => number
  auto?: typeof autoAuthorize
}

const abortableSleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const finish = (): void => { clearTimeout(t); signal?.removeEventListener('abort', finish); resolve() }
    const t = setTimeout(finish, ms)
    if (signal?.aborted) finish()
    else signal?.addEventListener('abort', finish, { once: true })
  })

export class GithubLogin {
  private state: GithubLoginState = { phase: 'idle' }
  private controller: AbortController | null = null
  private readonly load: () => Promise<GithubAuth | null>
  private readonly save: (auth: GithubAuth) => Promise<void>
  private readonly clear: () => Promise<void>
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  private readonly now: () => number
  private readonly auto: typeof autoAuthorize
  private persistence: Promise<unknown> = Promise.resolve()

  private persist<T>(action: () => Promise<T>): Promise<T> {
    const result = this.persistence.then(action)
    this.persistence = result.catch(() => undefined)
    return result
  }

  constructor(private readonly deps: LoginDeps) {
    this.load = deps.load ?? (() => loadGithubAuth())
    this.save = deps.save ?? ((a) => saveGithubAuth(a))
    this.clear = deps.clear ?? (() => clearGithubAuth())
    this.sleep = deps.sleep ?? abortableSleep
    this.now = deps.now ?? Date.now
    this.auto = deps.auto ?? autoAuthorize
  }

  current(): GithubLoginState {
    return this.state
  }

  async status(): Promise<GithubStatus> {
    const auth = await this.load().catch(() => null)
    return {
      configured: !!this.deps.clientId(),
      connected: !!auth,
      ...(auth ? { login: auth.login } : {}),
      autoAvailable: !!this.deps.autoBridge()
    }
  }

  private set(next: GithubLoginState): void {
    this.state = next
    this.deps.emit(next)
  }

  /** Começa (ou recomeça) a conexão. Devolve o primeiro estado com o código. */
  async start(): Promise<GithubLoginState> {
    this.cancelRunning()
    const clientId = this.deps.clientId()
    if (!clientId) {
      this.set({ phase: 'not-configured' })
      return this.state
    }
    const controller = new AbortController()
    this.controller = controller
    this.set({ phase: 'starting' })
    let code
    try {
      code = await requestDeviceCode(clientId, this.deps.fetchFn, controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return this.state
      const message = error instanceof DeviceFlowError ? error.message : 'Não deu para falar com o GitHub.'
      this.set({ phase: 'error', message })
      return this.state
    }
    if (controller.signal.aborted) return this.state
    const bridge = this.deps.autoBridge()
    const base = { phase: 'code' as const, userCode: code.userCode, verificationUri: code.verificationUri, expiresAt: this.now() + code.expiresInS * 1000 }
    this.set(bridge ? { ...base, auto: 'trying' } : { ...base, auto: 'manual', fallback: 'no-bridge' })
    void this.runPoll(clientId, code, controller)
    if (bridge) {
      void this.auto(code.userCode, code.verificationUri, { bridge, signal: controller.signal })
        .catch((): AutoResult => ({ ok: false, reason: 'error' }))
        .then((r) => {
          const s = this.state
          if (controller.signal.aborted || r.ok || s.phase !== 'code') return
          this.set({ ...s, auto: 'manual', fallback: r.reason })
        })
    }
    return this.state
  }

  private async runPoll(clientId: string, code: Parameters<typeof pollForToken>[1], controller: AbortController): Promise<void> {
    const outcome: PollOutcome = await pollForToken(clientId, code, {
      fetchFn: this.deps.fetchFn,
      sleep: this.sleep,
      now: this.now,
      signal: controller.signal
    })
    const active = (): boolean => !controller.signal.aborted && this.controller === controller
    const finish = (state: GithubLoginState): void => {
      if (!active()) return
      this.cancelRunning() // também encerra a automação que ainda estiver aguardando
      this.set(state)
    }
    if (!active()) return
    if (outcome.kind === 'canceled') return
    if (outcome.kind === 'expired') return finish({ phase: 'expired' })
    if (outcome.kind === 'denied') return finish({ phase: 'denied' })
    if (outcome.kind === 'error') return finish({ phase: 'error', message: outcome.message })
    const user = await fetchGithubUser(outcome.token, this.deps.fetchFn, controller.signal)
    if (!active()) return
    if (!user) return finish({ phase: 'error', message: 'Conectou, mas não deu para ler a sua conta do GitHub. Tente de novo.' })
    try {
      await this.persist(async () => {
        if (!active()) return
        await this.save({ token: outcome.token, login: user.login, id: user.id })
        // Cancelar durante uma gravação não pode deixar um token tardio. A fila
        // impede que esta limpeza apague a conexão de uma tentativa mais nova.
        if (!active()) await this.clear()
      })
    } catch {
      const error: GithubLoginState = { phase: 'error', message: 'Não deu para guardar ou apagar a conexão com segurança neste computador.' }
      if (active()) finish(error)
      else if (!this.controller) this.set(error)
      return
    }
    finish({ phase: 'connected', login: user.login })
  }

  private cancelRunning(): void {
    this.controller?.abort()
    this.controller = null
  }

  cancel(): void {
    this.cancelRunning()
    this.set({ phase: 'idle' })
  }

  async disconnect(): Promise<GithubStatus> {
    this.cancelRunning()
    try {
      await this.persist(() => this.clear())
    } catch {
      this.set({ phase: 'error', message: 'Não deu para apagar a conexão com segurança. Tente desconectar de novo.' })
      return this.status()
    }
    // Uma nova tentativa pode ter começado enquanto a limpeza aguardava.
    if (!this.controller) this.set({ phase: 'idle' })
    return this.status()
  }
}
