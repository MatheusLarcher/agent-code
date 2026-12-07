/**
 * Worktrees das tarefas (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md): criar, remover e juntar na
 * main. Pasta `<projeto>.tarefas/<slug>`, branch `tarefa/<slug>`. Todo git passa pelo `runGit` do app.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { slugDaTarefa, type TarefaWorktree } from '../../shared/tarefaWorktree'
import { runGit, type GitRunner } from '../po/poGit'
import { identityArgs, type GithubIdentity } from '../git/gitSave'

export class TarefaErro extends Error {}

const pastaDasTarefas = (projeto: string): string => `${projeto}.tarefas`

async function ehRepo(projeto: string, run: GitRunner): Promise<boolean> {
  return run(projeto, ['rev-parse', '--is-inside-work-tree']).then((s) => s.trim() === 'true', () => false)
}

export async function criarWorktree(projeto: string, nome: string, base: string, run: GitRunner = runGit): Promise<TarefaWorktree> {
  if (!nome.trim()) throw new TarefaErro('Dê um nome para a tarefa.')
  if (!(await ehRepo(projeto, run))) throw new TarefaErro('Esta pasta não é um repositório git: a tarefa precisa de git para ter uma cópia própria.')
  const ok = await run(projeto, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]).then(() => true, () => false)
  if (!ok) throw new TarefaErro(`A branch base "${base}" não existe neste projeto.`)
  const raiz = pastaDasTarefas(projeto)
  const pastas = existsSync(raiz) ? readdirSync(raiz) : []
  const branches = (await run(projeto, ['branch', '--list', 'tarefa/*', '--format=%(refname:short)']).catch(() => ''))
    .split('\n').map((b) => b.trim().replace(/^tarefa\//, '')).filter(Boolean)
  const slug = slugDaTarefa(nome, [...pastas, ...branches])
  const pasta = join(raiz, slug)
  const branch = `tarefa/${slug}`
  try {
    await run(projeto, ['worktree', 'add', '-b', branch, pasta, base], { write: true })
  } catch (e) {
    throw new TarefaErro(`O git não conseguiu criar a cópia da tarefa: ${(e as Error).message.split('\n')[0]}`)
  }
  return { nome: nome.trim(), slug, branch, pasta, base, criadaEm: Date.now() }
}

async function mudancas(pasta: string, run: GitRunner): Promise<string[]> {
  const s = await run(pasta, ['status', '--porcelain'])
  return s.split('\n').map((l) => l.slice(3).trim()).filter(Boolean)
}

export async function removerWorktree(
  t: TarefaWorktree,
  projeto: string,
  opts: { forcar: boolean },
  run: GitRunner = runGit
): Promise<{ ok: true } | { ok: false; motivo: 'mudancas'; arquivos: string[] }> {
  if (existsSync(t.pasta) && !opts.forcar) {
    const arquivos = await mudancas(t.pasta, run)
    if (arquivos.length > 0) return { ok: false, motivo: 'mudancas', arquivos }
  }
  await run(projeto, ['worktree', 'remove', ...(opts.forcar ? ['--force'] : []), t.pasta], { write: true }).catch(async () => {
    // Pasta já apagada à mão: só limpa o registro do git.
    await run(projeto, ['worktree', 'prune'], { write: true })
  })
  // A branch só sai se já foi juntada (o -d recusa o que não foi).
  await run(projeto, ['branch', '-d', t.branch], { write: true }).catch(() => undefined)
  return { ok: true }
}

export async function juntarNaMain(
  t: TarefaWorktree,
  projeto: string,
  run: GitRunner = runGit,
  github: GithubIdentity | null = null
): Promise<{ ok: boolean; mensagem: string }> {
  const sujos = await mudancas(projeto, run)
  if (sujos.length > 0) return { ok: false, mensagem: `O projeto tem mudanças não salvas (${sujos.slice(0, 3).join(', ')}). Salve ou descarte antes de juntar.` }
  try {
    // Sem nome/e-mail no git da máquina, o merge usa a identidade que o "salvar" do app já usa.
    const id = await identityArgs(projeto, run, undefined, github)
    await run(projeto, [...id, 'merge', '--no-ff', '-m', `Junta a tarefa: ${t.nome}`, t.branch], { write: true })
    return { ok: true, mensagem: `A tarefa "${t.nome}" foi juntada na ${t.base}.` }
  } catch (e) {
    await run(projeto, ['merge', '--abort'], { write: true }).catch(() => undefined)
    return { ok: false, mensagem: `Não deu para juntar sem conflito: ${(e as Error).message.split('\n')[0]}. Nada foi alterado.` }
  }
}
