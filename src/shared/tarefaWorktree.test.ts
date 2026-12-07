// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { estadoDaTarefa, pastaDeTrabalho, slugDaTarefa, type TarefaWorktree as Tarefa } from './tarefaWorktree'

const t = (over: Partial<Tarefa> = {}): Tarefa => ({
  nome: 'Tela de login', slug: 'tela-de-login', branch: 'tarefa/tela-de-login', pasta: 'C:/p.tarefas/tela-de-login', base: 'main', criadaEm: 0, ...over
})

describe('tarefas', () => {
  it('slug sem acento, espaço nem símbolo', () => {
    expect(slugDaTarefa('Tela de Login!', [])).toBe('tela-de-login')
    expect(slugDaTarefa('  Relatório  em PDF ', [])).toBe('relatorio-em-pdf')
  })
  it('slug repetido ganha -2, -3', () => {
    expect(slugDaTarefa('Tela de login', ['tela-de-login'])).toBe('tela-de-login-2')
    expect(slugDaTarefa('Tela de login', ['tela-de-login', 'tela-de-login-2'])).toBe('tela-de-login-3')
  })
  it('slug vazio vira "tarefa" e corta em 40', () => {
    expect(slugDaTarefa('!!!', [])).toBe('tarefa')
    expect(slugDaTarefa('a'.repeat(60), []).length).toBe(40)
  })
  it('pastaDeTrabalho: a da tarefa, senão a do projeto', () => {
    expect(pastaDeTrabalho({ cwd: 'C:/p' })).toBe('C:/p')
    expect(pastaDeTrabalho({ cwd: 'C:/p', tarefa: t() })).toBe('C:/p.tarefas/tela-de-login')
  })
  it('estado: juntado → concluída; PR aberto ou último pedido concluído → em revisão; senão fazendo', () => {
    expect(estadoDaTarefa(t({ pr: { numero: 1, url: 'u', estado: 'juntado' } }), false)).toBe('concluida')
    expect(estadoDaTarefa(t({ pr: { numero: 1, url: 'u', estado: 'aberto' } }), false)).toBe('em-revisao')
    expect(estadoDaTarefa(t(), true)).toBe('em-revisao')
    expect(estadoDaTarefa(t(), false)).toBe('fazendo')
  })
})
