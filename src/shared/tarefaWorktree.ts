/**
 * Tarefa com worktree (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md): um campo opcional da
 * conversa. `conv.cwd` continua sendo a pasta do PROJETO (agrupa na barra); `pastaDeTrabalho` é onde o agente
 * trabalha. Nome próprio porque "tarefas" já é o registro de tarefas agendadas (tarefas.ts).
 */
export interface TarefaWorktree {
  nome: string
  slug: string
  branch: string
  pasta: string
  base: string
  issue?: { numero: number; titulo: string; url: string }
  pr?: { numero: number; url: string; estado: 'aberto' | 'aprovado' | 'juntado' | 'fechado' }
  criadaEm: number
}

export type EstadoTarefa = 'fazendo' | 'em-revisao' | 'concluida'

const SLUG_MAX = 40

export function slugDaTarefa(nome: string, existentes: readonly string[]): string {
  const base =
    nome
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, SLUG_MAX)
      .replace(/-+$/g, '') || 'tarefa'
  if (!existentes.includes(base)) return base
  for (let n = 2; ; n++) {
    const sufixo = `-${n}`
    const s = `${base.slice(0, SLUG_MAX - sufixo.length)}${sufixo}`
    if (!existentes.includes(s)) return s
  }
}

export function pastaDeTrabalho(c: { cwd: string; tarefa?: TarefaWorktree }): string {
  return c.tarefa?.pasta ?? c.cwd
}

export function estadoDaTarefa(t: TarefaWorktree, ultimoPedidoConcluido: boolean): EstadoTarefa {
  if (t.pr?.estado === 'juntado') return 'concluida'
  if (t.pr && t.pr.estado !== 'fechado') return 'em-revisao'
  return ultimoPedidoConcluido ? 'em-revisao' : 'fazendo'
}
