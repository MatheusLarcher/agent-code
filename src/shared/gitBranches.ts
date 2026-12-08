/** Commits de outras branches do origin que ainda não estão na branch atual. */
export const GitBranchChannels = { list: 'git:branches', bring: 'git:branches-bring', diff: 'git:branches-diff', workingDiff: 'git:working-diff' } as const

export interface GitOtherCommit { hash: string; author: string; when: string; subject: string }
export type GitFileStatus = 'new' | 'changed' | 'removed' | 'renamed'
export interface GitOtherFile {
  path: string
  /** Nome antigo, quando foi renomeado. */
  from?: string
  status: GitFileStatus
  added: number
  removed: number
  binary: boolean
}
export interface GitDiffLine { kind: 'add' | 'del' | 'same'; before: number | null; after: number | null; text: string }
export interface GitDiffHunk { head: string; lines: GitDiffLine[] }
export interface GitFileDiff {
  /** false = não deu para ler (branch sumiu, git falhou). */
  ok: boolean
  hunks: GitDiffHunk[]
  /** Arquivo grande: só o começo veio. */
  truncated: boolean
}
export interface GitOtherBranch {
  /** Nome sem `origin/`. */
  name: string
  /** Commit mais novo (marca "já vi" e o aviso). */
  tip: string
  /** Quantos commits não estão na branch atual (sem contar os já copiados). */
  count: number
  /** Os mais novos primeiro, no máximo 5. */
  commits: GitOtherCommit[]
  /** Quanto a branch atual andou sem ela. */
  behind: number
  /** No máximo 50; `fileCount` é o total. */
  files: GitOtherFile[]
  fileCount: number
  added: number
  removed: number
  /** null = o git desta máquina não sabe testar sem mexer nos arquivos. */
  conflicts: string[] | null
}
export interface GitBranchesResult { current: string | null; branches: GitOtherBranch[]; quiet: string[] }
export type GitBringCode = 'invalid-input' | 'busy' | 'gone' | 'conflict' | 'local-changes' | 'failed'
export interface GitBringResult { ok: boolean; code?: GitBringCode }
export interface GitBranchApi {
  gitBranches(cwd: string): Promise<GitBranchesResult>
  gitBringBranch(cwd: string, name: string): Promise<GitBringResult>
  gitBranchDiff(cwd: string, name: string, path: string, from?: string): Promise<GitFileDiff>
  /** As edições de um arquivo ainda não salvo (janela de salvar). */
  gitWorkingDiff(cwd: string, path: string): Promise<GitFileDiff>
}
