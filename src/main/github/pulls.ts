/**
 * PR e issues da tarefa com worktree (docs/superpowers/specs/2026-12-07-tarefas-worktree-design.md). Mesmo padrão
 * de repos.ts: token do login do app, cabeçalhos da API v3, tempo limite e validação com zod. O push da branch é
 * feito antes, pela fila de rede do git (gitNetwork).
 */
import { z } from 'zod'
import type { TarefaWorktree } from '../../shared/tarefaWorktree'
import type { FetchLike } from './deviceFlow'

export class GithubErro extends Error {}

type Pr = NonNullable<TarefaWorktree['pr']>
const API = 'https://api.github.com'

async function chamar(fetchFn: FetchLike, token: string, caminho: string, init: { method?: string; body?: unknown } = {}): Promise<Awaited<ReturnType<FetchLike>>> {
  const res = await fetchFn(`${API}${caminho}`, {
    method: init.method ?? 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'Agent-Code', 'X-GitHub-Api-Version': '2022-11-28' },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
  }).catch(() => {
    throw new GithubErro('Sem conexão com o GitHub agora. Tente de novo em instantes.')
  })
  if (res.status === 401) throw new GithubErro('O acesso ao GitHub venceu. Reconecte o GitHub em Configurações.')
  return res
}

/** Dono e repositório a partir da URL do `origin` (https ou ssh do github.com). */
export function donoERepoDaUrl(url: string): { dono: string; repo: string } | null {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url.trim())
  return m ? { dono: m[1], repo: m[2] } : null
}

const prSchema = z.object({ number: z.number().int().positive(), html_url: z.string() })

export async function abrirPr(dono: string, repo: string, t: TarefaWorktree, corpo: string, token: string, fetchFn: FetchLike = fetch): Promise<Pr> {
  const res = await chamar(fetchFn, token, `/repos/${dono}/${repo}/pulls`, {
    method: 'POST',
    body: { title: t.nome, head: t.branch, base: t.base, body: corpo }
  })
  if (res.status === 422) {
    const body = (await res.json().catch(() => ({}))) as { errors?: { message?: string }[] }
    if ((body.errors ?? []).some((e) => /already exists/i.test(e.message ?? ''))) {
      const lista = await chamar(fetchFn, token, `/repos/${dono}/${repo}/pulls?head=${dono}:${t.branch}&state=open`)
      const achado = z.array(prSchema).safeParse(await lista.json().catch(() => null))
      if (achado.success && achado.data[0]) return { numero: achado.data[0].number, url: achado.data[0].html_url, estado: 'aberto' }
    }
    throw new GithubErro('O GitHub recusou o PR. Confira se a branch tem commits novos em relação à base.')
  }
  if (!res.ok) throw new GithubErro(`O GitHub não criou o PR (erro ${res.status}).`)
  const pr = prSchema.safeParse(await res.json().catch(() => null))
  if (!pr.success) throw new GithubErro('Resposta inesperada do GitHub ao criar o PR.')
  return { numero: pr.data.number, url: pr.data.html_url, estado: 'aberto' }
}

export async function estadoDoPr(dono: string, repo: string, numero: number, token: string, fetchFn: FetchLike = fetch): Promise<Pr['estado']> {
  const res = await chamar(fetchFn, token, `/repos/${dono}/${repo}/pulls/${numero}`)
  if (!res.ok) throw new GithubErro(`Não deu para ler o PR #${numero} (erro ${res.status}).`)
  const pr = z.object({ state: z.string(), merged: z.boolean().optional() }).safeParse(await res.json().catch(() => null))
  if (!pr.success) throw new GithubErro('Resposta inesperada do GitHub ao ler o PR.')
  if (pr.data.merged) return 'juntado'
  if (pr.data.state === 'closed') return 'fechado'
  const revs = await chamar(fetchFn, token, `/repos/${dono}/${repo}/pulls/${numero}/reviews`)
  const lista = z.array(z.object({ state: z.string() })).safeParse(revs.ok ? await revs.json().catch(() => null) : null)
  return lista.success && lista.data.some((r) => r.state === 'APPROVED') ? 'aprovado' : 'aberto'
}

export async function issuesAbertas(dono: string, repo: string, token: string, fetchFn: FetchLike = fetch): Promise<{ numero: number; titulo: string; url: string }[]> {
  const res = await chamar(fetchFn, token, `/repos/${dono}/${repo}/issues?state=open&per_page=50`)
  if (!res.ok) throw new GithubErro(`Não deu para ler as issues (erro ${res.status}).`)
  const lista = z
    .array(z.object({ number: z.number(), title: z.string(), html_url: z.string(), pull_request: z.unknown().optional() }))
    .safeParse(await res.json().catch(() => null))
  if (!lista.success) return []
  return lista.data.filter((i) => i.pull_request === undefined).map((i) => ({ numero: i.number, titulo: i.title, url: i.html_url }))
}
