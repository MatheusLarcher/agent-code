/** "Trocar pasta do projeto" (botão direito no projeto): todas as conversas da pasta passam para outra. */
import type { FolderContents, PlanningResult } from '@shared/ipc'
import { avisoDaPasta } from './confirmarPasta'
import { ipcErrorMessage } from './ipcError'
import type { Conversation } from './types'
import type { ConfirmOptions, ToastType } from './ui/UiProvider'

/**
 * As conversas de `from` em `to`. `antigaExiste`: a pasta antiga continua no PC, ou seja, era o projeto
 * errado — a identidade gravada sai e a fila grava a da pasta nova. Mantê-la devolveria as conversas à
 * pasta antiga na próxima vez que ela fosse aberta (o banco guarda UMA pasta por projeto em cada PC).
 * Pasta que sumiu foi só movida/renomeada: a identidade fica, e o outro PC segue com a pasta dele.
 */
export function moverConversas(list: readonly Conversation[], from: string, to: string, antigaExiste: boolean): Conversation[] {
  return list.map((c) => {
    if (c.cwd !== from) return c
    const next: Conversation & Record<string, unknown> = { ...c, cwd: to }
    if (next.handoffPlan?.projectCwd === from) next.handoffPlan = { ...next.handoffPlan, projectCwd: to }
    if (antigaExiste) for (const campo of ['projectId', 'projectSignature', 'projectRemoteGit']) delete next[campo]
    return next
  })
}

export interface TrocarPastaDeps {
  api: {
    pickDirectory(uso?: 'projeto'): Promise<string | null>
    pathExists(p: string): Promise<boolean>
    folderContents(p: string): Promise<FolderContents>
    planningCopyPlans(req: { projectCwd: string; from: string; slugs: string[] }): Promise<PlanningResult<{ jaExistiam: string[] }>>
  }
  /** Todas as conversas da pasta no banco, inclusive as que a barra ainda não carregou. */
  carregar(path: string): Promise<Conversation[]>
  /** As conversas que estão na tela agora. */
  atuais(): Conversation[]
  ocupada(id: string): boolean
  /** Encerra a sessão parada da conversa: ela nasceu na pasta antiga. */
  encerrar(id: string): Promise<void>
  /** Põe na tela (e na fila de gravação) as conversas movidas. */
  aplicar(from: string, to: string, carregadas: Conversation[], antigaExiste: boolean): void
  confirmar(o: ConfirmOptions): Promise<boolean>
  notify(tipo: ToastType, msg: string): void
}

const nome = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

export async function trocarPastaDoProjeto(from: string, d: TrocarPastaDeps): Promise<void> {
  const temOcupada = (): boolean => {
    const ocupada = d.atuais().some((c) => c.cwd === from && d.ocupada(c.id))
    if (ocupada) d.notify('aviso', `Há um agente trabalhando em ${nome(from)}. Espere terminar ou pare a sessão para trocar a pasta.`)
    return ocupada
  }
  try {
    if (temOcupada()) return
    const to = await d.api.pickDirectory('projeto')
    if (!to) return
    if (to === from) return d.notify('aviso', 'O projeto já usa essa pasta.')
    if (!(await d.api.pathExists(to))) return d.notify('erro', 'A pasta selecionada não está disponível.')
    const aviso = avisoDaPasta(to, await d.api.folderContents(to).catch(() => null))
    const ok = await d.confirmar({
      title: 'Trocar a pasta do projeto?',
      message: `Todas as conversas de "${nome(from)}" vão passar a usar a pasta abaixo. Nenhum arquivo é movido ou apagado.${aviso ? ` ${aviso.message}` : ''}`,
      detail: aviso?.detail ?? to,
      confirmLabel: 'Trocar pasta'
    })
    if (!ok) return
    const carregadas = await d.carregar(from)
    const antigaExiste = await d.api.pathExists(from)
    const naTela = d.atuais()
    const ids = new Set(naTela.map((c) => c.id))
    const todas = [...naTela, ...carregadas.filter((c) => !ids.has(c.id))].filter((c) => c.cwd === from)
    const slugs = [...new Set(todas.flatMap((c) => [c.planningSlug, c.handoffSlug, c.handoffPlan?.projectCwd === from ? c.handoffPlan.slug : undefined]))]
      .filter((s): s is string => !!s)
    let jaExistiam: string[] = []
    if (slugs.length) {
      const r = await d.api.planningCopyPlans({ projectCwd: to, from, slugs })
      if (!r.ok) throw new Error('Os planejamentos não puderam ser copiados. Nenhuma conversa mudou de pasta.')
      jaExistiam = r.jaExistiam
    }
    // Um agente pode ter começado enquanto o diálogo estava aberto.
    if (temOcupada()) return
    await Promise.all(todas.map((c) => d.encerrar(c.id)))
    d.aplicar(from, to, carregadas, antigaExiste)
    d.notify('sucesso', `Pasta trocada: ${to}`)
    if (jaExistiam.length) {
      d.notify('aviso', `A pasta nova já tinha planejamento com o mesmo nome, e ele foi mantido: ${jaExistiam.join(', ')}.`)
    }
  } catch (error) {
    d.notify('erro', ipcErrorMessage(error, 'Não foi possível trocar a pasta do projeto.'))
  }
}
