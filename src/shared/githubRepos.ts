/** Lista de projetos do GitHub (repositórios) e o "copiar para esta máquina" (clonar). */
export interface GithubRepoView {
  fullName: string
  name: string
  owner: string
  /** Dono é a própria conta conectada (não mostra "de <dono>"). */
  mine: boolean
  private: boolean
  pushedAt: string | null
  /** A pasta já existe nesta máquina com o mesmo endereço (abre sem copiar). */
  local: boolean
}
export type GithubReposResult =
  | { ok: true; repos: GithubRepoView[]; hasMore: boolean; root: string; clientId: string }
  | { ok: false; reason: 'disconnected' | 'network' | 'invalid' }
export type GithubCloneResult =
  | { ok: true; path: string; existed: boolean }
  | { ok: false; reason: 'invalid' | 'disconnected' | 'unknown-repo' | 'busy' | 'invalid-name' | 'no-room' | 'canceled' | 'failed' }
export interface GithubCloneProgress { fullName: string; percent: number }

export const GithubReposChannels = {
  list: 'github:repos',
  clone: 'github:clone',
  cloneCancel: 'github:clone-cancel',
  cloneProgress: 'github:clone-progress',
  cloneRoot: 'github:clone-root',
  pickCloneRoot: 'github:clone-root-pick'
} as const

export interface GithubReposApi {
  /** Página 1, 2…; a lista guardada no main é a única fonte do endereço para copiar. */
  githubRepos(page: number): Promise<GithubReposResult>
  githubClone(fullName: string): Promise<GithubCloneResult>
  githubCloneCancel(): Promise<void>
  onGithubCloneProgress(cb: (p: GithubCloneProgress) => void): () => void
  githubCloneRoot(): Promise<string>
  /** Abre o seletor de pasta; devolve a pasta nova ou null se cancelou. */
  githubPickCloneRoot(): Promise<string | null>
}
