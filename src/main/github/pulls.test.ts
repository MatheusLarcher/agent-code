// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { abrirPr, donoERepoDaUrl, estadoDoPr, issuesAbertas, GithubErro } from './pulls'

const res = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response
const t = { nome: 'Tela de login', slug: 'tela-de-login', branch: 'tarefa/tela-de-login', pasta: 'x', base: 'main', criadaEm: 0 }

describe('GitHub da tarefa', () => {
  it('donoERepoDaUrl lê https e ssh', () => {
    expect(donoERepoDaUrl('https://github.com/erick/loja.git')).toEqual({ dono: 'erick', repo: 'loja' })
    expect(donoERepoDaUrl('git@github.com:erick/loja.git')).toEqual({ dono: 'erick', repo: 'loja' })
    expect(donoERepoDaUrl('https://gitlab.com/a/b')).toBeNull()
  })

  it('abre o PR com título, corpo e base', async () => {
    const f = vi.fn(async () => res(201, { number: 34, html_url: 'https://github.com/erick/loja/pull/34' }))
    expect(await abrirPr('erick', 'loja', t, 'corpo', 'tk', f)).toEqual({ numero: 34, url: 'https://github.com/erick/loja/pull/34', estado: 'aberto' })
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.github.com/repos/erick/loja/pulls')
    expect(JSON.parse(String(init.body))).toEqual({ title: 'Tela de login', head: 'tarefa/tela-de-login', base: 'main', body: 'corpo' })
  })

  it('PR que já existe para a branch é reusado', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(res(422, { message: 'Validation Failed', errors: [{ message: 'A pull request already exists for erick:tarefa/tela-de-login.' }] }))
      .mockResolvedValueOnce(res(200, [{ number: 7, html_url: 'u7' }]))
    expect(await abrirPr('erick', 'loja', t, '', 'tk', f)).toEqual({ numero: 7, url: 'u7', estado: 'aberto' })
    expect(String(f.mock.calls[1][0])).toContain('/pulls?head=erick:tarefa/tela-de-login&state=open')
  })

  it('token vencido: erro "reconecte o GitHub"', async () => {
    const f = vi.fn(async () => res(401, {}))
    await expect(abrirPr('erick', 'loja', t, '', 'tk', f)).rejects.toThrow(/Reconecte o GitHub/)
    await expect(abrirPr('erick', 'loja', t, '', 'tk', f)).rejects.toBeInstanceOf(GithubErro)
  })

  it('estado do PR: juntado, aprovado, fechado, aberto', async () => {
    const pr = (o: object) => vi.fn().mockResolvedValueOnce(res(200, { state: 'open', merged: false, ...o })).mockResolvedValueOnce(res(200, []))
    expect(await estadoDoPr('e', 'l', 1, 'tk', pr({ merged: true, state: 'closed' }))).toBe('juntado')
    expect(await estadoDoPr('e', 'l', 1, 'tk', pr({ state: 'closed' }))).toBe('fechado')
    const aprovado = vi.fn().mockResolvedValueOnce(res(200, { state: 'open', merged: false })).mockResolvedValueOnce(res(200, [{ state: 'APPROVED' }]))
    expect(await estadoDoPr('e', 'l', 1, 'tk', aprovado)).toBe('aprovado')
    expect(await estadoDoPr('e', 'l', 1, 'tk', pr({}))).toBe('aberto')
  })

  it('issues abertas sem os PRs', async () => {
    const f = vi.fn(async () => res(200, [{ number: 12, title: 'Login quebra', html_url: 'u12' }, { number: 13, title: 'PR', html_url: 'u13', pull_request: {} }]))
    expect(await issuesAbertas('e', 'l', 'tk', f)).toEqual([{ numero: 12, titulo: 'Login quebra', url: 'u12' }])
  })
})
