/** Commits de outras branches do origin que ainda não estão na branch atual. */
export const GitBranchChannels = { list: 'git:branches', bring: 'git:branches-bring' } as const

export interface GitOtherCommit { hash: string; author: string; when: string; subject: string }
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
  files: string[]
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
}
