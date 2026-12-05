/**
 * Tipos e canais da conta do GitHub (processo principal ↔ tela). O token
 * nunca atravessa esta fronteira: a tela só sabe "conectado como <login>".
 */

export const GithubChannels = {
  status: 'github:status',
  loginStart: 'github:login-start',
  loginCancel: 'github:login-cancel',
  loginState: 'github:login-state',
  disconnect: 'github:disconnect',
  /** Evento main → tela: o estado do login mudou. */
  loginChanged: 'github:login-changed'
} as const

/** Onde o usuário revoga o acesso (o app só apaga o token local). */
export const GITHUB_APPLICATIONS_URL = 'https://github.com/settings/applications'
export const GITHUB_DEVICE_URL = 'https://github.com/login/device'

export interface GithubStatus {
  /** false = falta o Client ID do OAuth App "Agent Code". */
  configured: boolean
  connected: boolean
  login?: string
  /** Controle do Chrome ligado e extensão conectada: o app autoriza sozinho. */
  autoAvailable: boolean
}

/** Por que o caminho automático parou e o código apareceu para colar. */
export type GithubAutoFallback = 'no-bridge' | 'not-logged-in' | 'name-mismatch' | 'timeout' | 'error'

export type GithubLoginState =
  | { phase: 'idle' }
  | { phase: 'not-configured' }
  | { phase: 'starting' }
  | {
      phase: 'code'
      userCode: string
      verificationUri: string
      /** Epoch ms em que o código vence. */
      expiresAt: number
      /** trying = o app está autorizando pelo Chrome; manual = o usuário cola o código. */
      auto: 'trying' | 'manual'
      fallback?: GithubAutoFallback
    }
  | { phase: 'connected'; login: string }
  | { phase: 'expired' }
  | { phase: 'denied' }
  | { phase: 'error'; message: string }

export interface GithubApi {
  githubStatus(): Promise<GithubStatus>
  githubLoginStart(): Promise<GithubLoginState>
  githubLoginCancel(): Promise<void>
  githubLoginState(): Promise<GithubLoginState>
  githubDisconnect(): Promise<GithubStatus>
  onGithubLoginChanged(cb: (state: GithubLoginState) => void): () => void
}
