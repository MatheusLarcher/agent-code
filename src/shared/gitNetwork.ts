import type { GitRepoState } from './git'

export interface GitNetworkInfo {
  github: boolean
  connected: boolean
  canPush: boolean
  hasOrigin: boolean
  /** Permite primeiro envio, mesmo sem mudanças e sem upstream. */
  needsUpstream: boolean
}
export type GitNetworkCode = 'invalid-input' | 'not-repo' | 'no-origin' | 'no-branch' | 'connect-github' | 'unsafe-remote' | 'unsafe-upstream' | 'busy' | 'diverged' | 'local-changes' | 'fetch-failed' | 'push-rejected' | 'push-failed' | 'commit-failed' | 'operation-failed'
export interface GitNetworkResult {
  ok: boolean
  code?: GitNetworkCode
  message?: string
  state?: GitRepoState
  files?: string[]
  ahead?: number
  behind?: number
  commit?: string
  committed?: boolean
}
export interface GitSaveAndPushRequest { cwd: string; files: string[]; message: string }
export interface GitWatchVisibleRequest { paths: string[]; online: boolean }
export const GitNetworkChannels = {
  info: 'git:network-info', fetch: 'git:fetch', pull: 'git:pull', push: 'git:push',
  saveAndPush: 'git:save-and-push', watchVisible: 'git:watch-visible', changed: 'git:network-changed'
} as const
export interface GitNetworkApi {
  gitNetworkInfo(cwd: string): Promise<GitNetworkInfo>
  gitFetch(cwd: string): Promise<GitNetworkResult>
  gitPull(cwd: string): Promise<GitNetworkResult>
  /** Envia commits já salvos; também faz o primeiro envio de branch limpa. */
  gitPush(cwd: string): Promise<GitNetworkResult>
  gitSaveAndPush(request: GitSaveAndPushRequest): Promise<GitNetworkResult>
  /** Envie []/online:false quando a página estiver oculta. Limite: 100 caminhos absolutos. */
  gitWatchVisible(request: GitWatchVisibleRequest): Promise<{ ok: boolean }>
  onGitNetworkChanged(callback: (cwd: string) => void): () => void
}
