// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { criarWorktree, juntarNaMain, removerWorktree, TarefaErro } from './worktrees'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

function repo(): string {
  const raiz = mkdtempSync(join(tmpdir(), 'wt-'))
  dirs.push(raiz)
  const p = join(raiz, 'loja')
  execFileSync('git', ['init', '-q', '-b', 'main', p])
  writeFileSync(join(p, 'a.txt'), 'a\n')
  const git = (...a: string[]) => execFileSync('git', ['-C', p, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a])
  git('add', '-A')
  git('commit', '-q', '-m', 'inicio')
  return p
}
const git = (p: string, ...a: string[]) => execFileSync('git', ['-C', p, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a]).toString()

describe('worktrees', () => {
  it('cria a pasta ao lado do projeto e a branch tarefa/<slug>', async () => {
    const p = repo()
    const t = await criarWorktree(p, 'Tela de Login', 'main')
    expect(t).toMatchObject({ nome: 'Tela de Login', slug: 'tela-de-login', branch: 'tarefa/tela-de-login', base: 'main' })
    expect(t.pasta).toBe(join(`${p}.tarefas`, 'tela-de-login'))
    expect(existsSync(join(t.pasta, 'a.txt'))).toBe(true)
    expect(git(p, 'branch', '--list', 'tarefa/tela-de-login')).toMatch(/tarefa\/tela-de-login/)
  })

  it('nome repetido ganha -2', async () => {
    const p = repo()
    await criarWorktree(p, 'Tela', 'main')
    expect((await criarWorktree(p, 'Tela', 'main')).slug).toBe('tela-2')
  })

  it('projeto sem git: erro claro e nada criado', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'wt-'))
    dirs.push(raiz)
    await expect(criarWorktree(raiz, 'X', 'main')).rejects.toThrow(/não é um repositório git/)
    expect(existsSync(`${raiz}.tarefas`)).toBe(false)
  })

  it('base que não existe: erro claro', async () => {
    const p = repo()
    await expect(criarWorktree(p, 'X', 'nao-existe')).rejects.toBeInstanceOf(TarefaErro)
  })

  it('remover limpa; com mudança recusa e lista; forçar remove', async () => {
    const p = repo()
    const t = await criarWorktree(p, 'A', 'main')
    writeFileSync(join(t.pasta, 'novo.txt'), 'x')
    expect(await removerWorktree(t, p, { forcar: false })).toEqual({ ok: false, motivo: 'mudancas', arquivos: ['novo.txt'] })
    expect(await removerWorktree(t, p, { forcar: true })).toEqual({ ok: true })
    expect(existsSync(t.pasta)).toBe(false)
  })

  it('juntar na main com o projeto limpo faz o merge; com o projeto sujo recusa', async () => {
    const p = repo()
    const t = await criarWorktree(p, 'B', 'main')
    writeFileSync(join(t.pasta, 'b.txt'), 'b\n')
    git(t.pasta, 'add', '-A')
    git(t.pasta, 'commit', '-q', '-m', 'b')
    writeFileSync(join(p, 'sujo.txt'), 'x')
    expect((await juntarNaMain(t, p)).ok).toBe(false)
    rmSync(join(p, 'sujo.txt'))
    expect(await juntarNaMain(t, p)).toMatchObject({ ok: true })
    expect(existsSync(join(p, 'b.txt'))).toBe(true)
  })
})
