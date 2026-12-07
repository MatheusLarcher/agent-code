import type { TarefaWorktree } from './tarefaWorktree'

/** Canais das tarefas com worktree (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md). */
export const WorktreeChannels = {
  criar: 'worktree:criar',
  remover: 'worktree:remover',
  juntar: 'worktree:juntar',
  abrirPr: 'worktree:abrir-pr',
  estadoPr: 'worktree:estado-pr',
  issues: 'worktree:issues'
} as const

export type WorktreeResultado<T> = { ok: true; valor: T } | { ok: false; mensagem: string }
export interface WorktreeIssue { numero: number; titulo: string; url: string }

export interface WorktreeApi {
  worktreeCriar(req: { projeto: string; nome: string; base: string; issue?: WorktreeIssue }): Promise<WorktreeResultado<TarefaWorktree>>
  worktreeRemover(req: { projeto: string; tarefa: TarefaWorktree; forcar: boolean }): Promise<WorktreeResultado<{ removida: boolean; arquivos: string[] }>>
  worktreeJuntar(req: { projeto: string; tarefa: TarefaWorktree }): Promise<WorktreeResultado<string>>
  worktreeAbrirPr(req: { projeto: string; tarefa: TarefaWorktree; corpo: string }): Promise<WorktreeResultado<NonNullable<TarefaWorktree['pr']>>>
  worktreeEstadoPr(req: { projeto: string; numero: number }): Promise<WorktreeResultado<NonNullable<TarefaWorktree['pr']>['estado']>>
  worktreeIssues(req: { projeto: string }): Promise<WorktreeResultado<WorktreeIssue[]>>
}
