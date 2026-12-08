/**
 * Tipos e canais do git/GitHub (processo principal ↔ tela). Ficam aqui, e não
 * em shared/ipc.ts, para o arquivo de canais não crescer mais.
 */

export const GitChannels = {
  state: 'git:state',
  install: 'git:install',
  prepareSave: 'git:prepare-save',
  suggestMessage: 'git:suggest-message',
  commit: 'git:commit'
} as const

export type GitFileKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflict'

export interface GitChangedFile {
  /** Relativo à raiz do repositório, com `/`. */
  path: string
  kind: GitFileKind
  /** Renomeado: o caminho antigo (vai junto no salvamento). */
  from?: string
}

export interface GitRepoState {
  kind: 'repo'
  /** Raiz do repositório (pode ser pasta-mãe da do projeto). */
  root: string
  /** null com HEAD solto. */
  branch: string | null
  detached: boolean
  /** false = repositório sem nenhum commit ainda. */
  hasCommits: boolean
  hasOrigin: boolean
  /** Ex.: `origin/main`; null = branch sem upstream. */
  upstream: string | null
  /** Salvamentos ainda não enviados (0 sem upstream). */
  ahead: number
  /** Atualizações conhecidas para baixar, pela última referência (sem rede). */
  behind: number
  /** Total de arquivos alterados (o ●N). */
  changed: number
}

export type GitState =
  | { kind: 'missing-git' }
  | { kind: 'not-repo' }
  | { kind: 'error'; message: string }
  | GitRepoState

export interface GitInstallResult {
  ok: boolean
  message: string
}

/** Por que um arquivo não pode ir no salvamento. */
export type GitBlockReason = 'secret-name' | 'secret-content' | 'too-large'

export interface GitSaveFile extends GitChangedFile {
  /** Barrado: não pode ser marcado. */
  blocked: GitBlockReason | null
  /** Só tipo (ex.: "chave da AWS"), nunca o valor. */
  secretKind?: string
  /** Entre 50 e 100 MiB: vai, com aviso. */
  large: boolean
  sizeBytes: number | null
  /** Linhas a mais e a menos (como no GitHub). Ausente: não deu para contar; `binary`: arquivo não é texto. */
  added?: number
  removed?: number
  binary?: boolean
}

export type GitPrepareSaveResult =
  | { ok: true; state: GitRepoState; files: GitSaveFile[]; message: string; truncated: boolean }
  | { ok: false; state: GitState; error: string }

export interface GitCommitResult {
  ok: boolean
  error?: string
  /** Hash curto do commit criado. */
  commit?: string
}

export interface GitCommitRequest {
  cwd: string
  /** Caminhos relativos à raiz do repositório, como vieram do prepareSave. */
  files: string[]
  message: string
}

/** O que a tela chama (window.api); exposto por src/preload/gitApi.ts. */
export interface GitApi {
  gitState(cwd: string): Promise<GitState>
  gitInstall(): Promise<GitInstallResult>
  gitPrepareSave(cwd: string): Promise<GitPrepareSaveResult>
  /** Mensagem sugerida pelo modelo; null = fica a determinística. */
  gitSuggestMessage(cwd: string, files: string[], convId?: string): Promise<string | null>
  gitCommit(request: GitCommitRequest): Promise<GitCommitResult>
}

/** Limites do GitHub para arquivos (docs.github.com, "About large files on GitHub"). */
export const GIT_LARGE_WARN_BYTES = 50 * 1024 * 1024
export const GIT_LARGE_BLOCK_BYTES = 100 * 1024 * 1024
export const GIT_MESSAGE_MAX_CHARS = 2000
export const GIT_SAVE_MAX_FILES = 1000

const basenameOf = (p: string): string => p.split('/').pop() || p

/** "Atualiza 3 arquivos: a, b e c" — a mensagem que a janela mostra na hora. */
export function deterministicCommitMessage(paths: readonly string[]): string {
  const names = paths.map(basenameOf)
  const n = names.length
  if (n === 0) return ''
  const head = `Atualiza ${n} ${n === 1 ? 'arquivo' : 'arquivos'}: `
  if (n === 1) return head + names[0]
  if (n <= 3) return `${head}${names.slice(0, -1).join(', ')} e ${names[n - 1]}`
  return `${head}${names.slice(0, 3).join(', ')} e mais ${n - 3}`
}
