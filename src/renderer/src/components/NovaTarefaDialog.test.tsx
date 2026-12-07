import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NovaTarefaDialog } from './NovaTarefaDialog'

const tarefa = { nome: 'Tela', slug: 'tela', branch: 'tarefa/tela', pasta: 'C:/p.tarefas/tela', base: 'main', criadaEm: 0 }

function api(over = {}) {
  return {
    worktreeCriar: vi.fn(async () => ({ ok: true as const, valor: tarefa })),
    worktreeIssues: vi.fn(async () => ({ ok: true as const, valor: [{ numero: 12, titulo: 'Login quebra no celular', url: 'u' }] })),
    ...over
  }
}

describe('NovaTarefaDialog', () => {
  it('nome obrigatório: "Criar tarefa" desabilitado sem nome', () => {
    render(<NovaTarefaDialog projeto="C:/p" github={false} api={api()} onCriada={vi.fn()} onFechar={vi.fn()} />)
    expect((screen.getByRole('button', { name: 'Criar tarefa' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('cria com o nome e a base main e devolve a tarefa', async () => {
    const a = api()
    const onCriada = vi.fn()
    render(<NovaTarefaDialog projeto="C:/p" github={false} api={a} onCriada={onCriada} onFechar={vi.fn()} />)
    act(() => fireEvent.change(screen.getByLabelText('Nome da tarefa'), { target: { value: 'Tela de login' } }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Criar tarefa' })))
    expect(a.worktreeCriar).toHaveBeenCalledWith({ projeto: 'C:/p', nome: 'Tela de login', base: 'main' })
    expect(onCriada).toHaveBeenCalledWith(tarefa)
  })

  it('da issue: lista as issues e preenche o nome; a issue vai junto', async () => {
    const a = api()
    render(<NovaTarefaDialog projeto="C:/p" github api={a} onCriada={vi.fn()} onFechar={vi.fn()} />)
    await act(async () => fireEvent.click(screen.getByRole('tab', { name: 'Da issue do GitHub' })))
    await waitFor(() => screen.getByText('#12 Login quebra no celular'))
    act(() => fireEvent.click(screen.getByText('#12 Login quebra no celular')))
    expect((screen.getByLabelText('Nome da tarefa') as HTMLInputElement).value).toBe('Login quebra no celular')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Criar tarefa' })))
    expect(a.worktreeCriar).toHaveBeenCalledWith(expect.objectContaining({ issue: { numero: 12, titulo: 'Login quebra no celular', url: 'u' } }))
  })

  it('erro do git aparece no diálogo e ele não fecha', async () => {
    const onCriada = vi.fn()
    const a = api({ worktreeCriar: vi.fn(async () => ({ ok: false as const, mensagem: 'Esta pasta não é um repositório git' })) })
    render(<NovaTarefaDialog projeto="C:/p" github={false} api={a} onCriada={onCriada} onFechar={vi.fn()} />)
    act(() => fireEvent.change(screen.getByLabelText('Nome da tarefa'), { target: { value: 'X' } }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Criar tarefa' })))
    expect(screen.getByRole('alert').textContent).toContain('não é um repositório git')
    expect(onCriada).not.toHaveBeenCalled()
  })
})
