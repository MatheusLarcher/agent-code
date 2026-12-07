/**
 * As ações do menu da tarefa (Abrir PR, Juntar na main, Abrir a pasta, Remover), fora do App.tsx: o App só passa a
 * API, a confirmação, o aviso e como atualizar as conversas.
 */
import type { TarefaWorktree } from '@shared/tarefaWorktree'
import type { WorktreeApi } from '@shared/worktreeIpc'
import type { AcaoTarefa } from '../components/SidebarTarefas'
import type { Conversation } from '../types'

export interface AcoesDeps {
  api: Pick<WorktreeApi, 'worktreeAbrirPr' | 'worktreeJuntar' | 'worktreeRemover'> & { openInFolder(path: string): Promise<unknown> }
  confirmar(o: { title: string; message: string; confirmLabel: string; cancelLabel: string; danger?: boolean }): Promise<boolean>
  avisar(tipo: 'sucesso' | 'erro' | 'aviso', texto: string): void
  atualizar(ids: string[], patch: Partial<Conversation>): void
}

export async function executarAcao(d: AcoesDeps, projeto: string, acao: AcaoTarefa, t: TarefaWorktree, convs: readonly Conversation[]): Promise<void> {
  const ids = convs.map((c) => c.id)
  if (acao === 'abrir-pasta') {
    await d.api.openInFolder(t.pasta)
    return
  }
  if (acao === 'abrir-pr') {
    const corpo = ['Feito pelo Agent Code.', '', ...convs.map((c) => `- ${c.title}`), ...(t.issue ? ['', `Closes #${t.issue.numero}`] : [])].join('\n')
    const r = await d.api.worktreeAbrirPr({ projeto, tarefa: t, corpo })
    if (!r.ok) return d.avisar('erro', r.mensagem)
    d.atualizar(ids, { tarefa: { ...t, pr: r.valor } })
    d.avisar('sucesso', `PR #${r.valor.numero} aberto no GitHub.`)
    return
  }
  if (acao === 'juntar') {
    const r = await d.api.worktreeJuntar({ projeto, tarefa: t })
    d.avisar(r.ok ? 'sucesso' : 'erro', r.ok ? r.valor : r.mensagem)
    return
  }
  const ok = await d.confirmar({
    title: 'Remover tarefa',
    message: `Remover a cópia do código da tarefa "${t.nome}" deste computador? As conversas ficam; a branch continua no GitHub se já foi enviada.`,
    confirmLabel: 'Remover',
    cancelLabel: 'Cancelar',
    danger: true
  })
  if (!ok) return
  let r = await d.api.worktreeRemover({ projeto, tarefa: t, forcar: false })
  if (r.ok && !r.valor.removida) {
    const forcar = await d.confirmar({
      title: 'A tarefa tem mudanças não salvas',
      message: `Estes arquivos têm mudanças que não foram salvas no git: ${r.valor.arquivos.slice(0, 8).join(', ')}. Remover assim mesmo apaga essas mudanças.`,
      confirmLabel: 'Remover e apagar as mudanças',
      cancelLabel: 'Cancelar',
      danger: true
    })
    if (!forcar) return
    r = await d.api.worktreeRemover({ projeto, tarefa: t, forcar: true })
  }
  if (!r.ok) return d.avisar('erro', r.mensagem)
  d.atualizar(ids, { tarefa: undefined })
  d.avisar('sucesso', `Tarefa "${t.nome}" removida deste computador.`)
}
