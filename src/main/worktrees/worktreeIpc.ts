/**
 * Os canais das tarefas com worktree. Entrada validada com zod (pasta absoluta, projeto que o app conhece, nome não
 * vazio); git pelo serviço de worktrees; push pela rede do git do app; PR/issues pelo token do login do GitHub.
 */
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { WorktreeChannels, type WorktreeIssue, type WorktreeResultado } from '../../shared/worktreeIpc'
import type { TarefaWorktree } from '../../shared/tarefaWorktree'
import { donoERepoDaUrl } from '../github/pulls'

type Pr = NonNullable<TarefaWorktree['pr']>

export interface WorktreeIpcDeps {
  ipcMain: { handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void }
  /** A pasta é um projeto que o app conhece (lista de projetos). */
  projetoConhecido(projeto: string): boolean
  criar(projeto: string, nome: string, base: string): Promise<TarefaWorktree>
  remover(t: TarefaWorktree, projeto: string, opts: { forcar: boolean }): Promise<{ ok: true } | { ok: false; motivo: 'mudancas'; arquivos: string[] }>
  juntar(t: TarefaWorktree, projeto: string): Promise<{ ok: boolean; mensagem: string }>
  /** Algum agente trabalhando nesta pasta (gitProjectBusy). */
  projetoOcupado(projeto: string): Promise<boolean>
  push(pasta: string): Promise<{ ok: boolean; message?: string }>
  origem(projeto: string): Promise<string | null>
  token(): Promise<string | null>
  abrirPr(dono: string, repo: string, t: TarefaWorktree, corpo: string, token: string): Promise<Pr>
  estadoPr(dono: string, repo: string, numero: number, token: string): Promise<Pr['estado']>
  issues(dono: string, repo: string, token: string): Promise<WorktreeIssue[]>
}

const Pasta = z.string().min(1).max(4096).refine((s) => isAbsolute(s) && !s.includes('\0'))
const Tarefa = z.object({
  nome: z.string(), slug: z.string(), branch: z.string().regex(/^tarefa\/[a-z0-9-]+$/), pasta: Pasta, base: z.string().min(1),
  criadaEm: z.number(), issue: z.unknown().optional(), pr: z.unknown().optional()
}) as unknown as z.ZodType<TarefaWorktree>

const falha = (mensagem: string): WorktreeResultado<never> => ({ ok: false, mensagem })
const ok = <T>(valor: T): WorktreeResultado<T> => ({ ok: true, valor })
const msg = (e: unknown): string => (e as Error)?.message || 'Algo deu errado. Tente de novo.'

export function registerWorktreeIpc(d: WorktreeIpcDeps): void {
  const projetoValido = (p: unknown): string | null => {
    const r = Pasta.safeParse(p)
    return r.success && d.projetoConhecido(r.data) ? r.data : null
  }
  const github = async (projeto: string): Promise<{ dono: string; repo: string; token: string } | string> => {
    const token = await d.token()
    if (!token) return 'Conecte o GitHub em Configurações para abrir PR e ver issues.'
    const url = await d.origem(projeto)
    const alvo = url ? donoERepoDaUrl(url) : null
    if (!alvo) return 'Este projeto não tem um repositório do GitHub como origin.'
    return { ...alvo, token }
  }

  d.ipcMain.handle(WorktreeChannels.criar, async (_e, req) => {
    const r = z.object({ projeto: z.string(), nome: z.string().trim().min(1).max(80), base: z.string().trim().min(1).max(200) }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Dê um nome para a tarefa e escolha um projeto aberto no app.')
    try { return ok(await d.criar(projeto, r.data.nome, r.data.base)) } catch (e) { return falha(msg(e)) }
  })

  d.ipcMain.handle(WorktreeChannels.remover, async (_e, req) => {
    const r = z.object({ projeto: z.string(), tarefa: Tarefa, forcar: z.boolean() }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Pedido inválido.')
    try {
      const res = await d.remover(r.data.tarefa, projeto, { forcar: r.data.forcar })
      return ok(res.ok ? { removida: true, arquivos: [] } : { removida: false, arquivos: res.arquivos })
    } catch (e) { return falha(msg(e)) }
  })

  d.ipcMain.handle(WorktreeChannels.juntar, async (_e, req) => {
    const r = z.object({ projeto: z.string(), tarefa: Tarefa }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Pedido inválido.')
    if (await d.projetoOcupado(projeto)) return falha('Um agente está trabalhando neste projeto. Espere ele terminar para juntar.')
    const res = await d.juntar(r.data.tarefa, projeto).catch((e) => ({ ok: false, mensagem: msg(e) }))
    return res.ok ? ok(res.mensagem) : falha(res.mensagem)
  })

  d.ipcMain.handle(WorktreeChannels.abrirPr, async (_e, req) => {
    const r = z.object({ projeto: z.string(), tarefa: Tarefa, corpo: z.string().max(20_000) }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Pedido inválido.')
    const gh = await github(projeto)
    if (typeof gh === 'string') return falha(gh)
    const push = await d.push(r.data.tarefa.pasta).catch((e) => ({ ok: false, message: msg(e) }))
    if (!push.ok) return falha(`Não deu para enviar a branch da tarefa: ${push.message ?? 'o git recusou'}.`)
    try { return ok(await d.abrirPr(gh.dono, gh.repo, r.data.tarefa, r.data.corpo, gh.token)) } catch (e) { return falha(msg(e)) }
  })

  d.ipcMain.handle(WorktreeChannels.estadoPr, async (_e, req) => {
    const r = z.object({ projeto: z.string(), numero: z.number().int().positive() }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Pedido inválido.')
    const gh = await github(projeto)
    if (typeof gh === 'string') return falha(gh)
    try { return ok(await d.estadoPr(gh.dono, gh.repo, r.data.numero, gh.token)) } catch (e) { return falha(msg(e)) }
  })

  d.ipcMain.handle(WorktreeChannels.issues, async (_e, req) => {
    const r = z.object({ projeto: z.string() }).safeParse(req)
    const projeto = r.success ? projetoValido(r.data.projeto) : null
    if (!r.success || !projeto) return falha('Pedido inválido.')
    const gh = await github(projeto)
    if (typeof gh === 'string') return falha(gh)
    try { return ok(await d.issues(gh.dono, gh.repo, gh.token)) } catch (e) { return falha(msg(e)) }
  })
}
