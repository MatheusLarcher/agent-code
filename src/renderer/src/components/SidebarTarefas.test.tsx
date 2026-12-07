import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Conversation } from '../types'
import { SidebarTarefas, separarPorTarefa } from './SidebarTarefas'

const tarefa = (slug: string, over = {}) => ({ nome: slug.toUpperCase(), slug, branch: `tarefa/${slug}`, pasta: `C:/p.tarefas/${slug}`, base: 'main', criadaEm: 0, ...over })
const conv = (id: string, t?: ReturnType<typeof tarefa>) => ({ id, title: `conversa ${id}`, cwd: 'C:/p', messages: [], ...(t ? { tarefa: t } : {}) }) as unknown as Conversation

describe('separarPorTarefa', () => {
  it('agrupa por tarefa (slug) e devolve as sem tarefa à parte, na ordem', () => {
    const a = tarefa('a')
    const r = separarPorTarefa([conv('1', a), conv('2'), conv('3', a), conv('4', tarefa('b'))])
    expect(r.tarefas.map((g) => [g.tarefa.slug, g.convs.map((c) => c.id)])).toEqual([['a', ['1', '3']], ['b', ['4']]])
    expect(r.semTarefa.map((c) => c.id)).toEqual(['2'])
  })
})

describe('SidebarTarefas', () => {
  const base = { renderConv: (c: Conversation) => <div key={c.id}>{c.title}</div>, onNovaConversa: vi.fn(), onAcao: vi.fn(), github: true, ativaId: null as string | null }

  it('mostra a tarefa com estado e PR; as conversas só ao abrir', () => {
    const grupos = separarPorTarefa([conv('1', tarefa('login', { pr: { numero: 34, url: 'u', estado: 'aprovado' } }))]).tarefas
    render(<SidebarTarefas {...base} grupos={grupos} estadoDe={() => 'em-revisao'} />)
    expect(screen.getByText('LOGIN')).toBeTruthy()
    expect(screen.getByText('em revisão')).toBeTruthy()
    expect(screen.getByText('PR #34 ✓')).toBeTruthy()
    expect(screen.queryByText('conversa 1')).toBeNull()
    act(() => fireEvent.click(screen.getByText('LOGIN')))
    expect(screen.getByText('conversa 1')).toBeTruthy()
  })

  it('a tarefa da conversa ativa já vem aberta', () => {
    const grupos = separarPorTarefa([conv('1', tarefa('login'))]).tarefas
    render(<SidebarTarefas {...base} ativaId="1" grupos={grupos} estadoDe={() => 'fazendo'} />)
    expect(screen.getByText('conversa 1')).toBeTruthy()
  })

  it('menu: Abrir PR só com GitHub; Juntar, Abrir pasta e Remover sempre', () => {
    const onAcao = vi.fn()
    const grupos = separarPorTarefa([conv('1', tarefa('login'))]).tarefas
    const { rerender } = render(<SidebarTarefas {...base} onAcao={onAcao} grupos={grupos} estadoDe={() => 'fazendo'} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Ações da tarefa LOGIN' })))
    expect(screen.getByRole('menuitem', { name: 'Abrir PR' })).toBeTruthy()
    act(() => fireEvent.click(screen.getByRole('menuitem', { name: 'Juntar na main' })))
    expect(onAcao).toHaveBeenCalledWith('juntar', grupos[0].tarefa, grupos[0].convs)
    rerender(<SidebarTarefas {...base} github={false} onAcao={onAcao} grupos={grupos} estadoDe={() => 'fazendo'} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Ações da tarefa LOGIN' })))
    expect(screen.queryByRole('menuitem', { name: 'Abrir PR' })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Remover tarefa' })).toBeTruthy()
  })

  it('"+" na tarefa abre outra conversa nela', () => {
    const onNovaConversa = vi.fn()
    const grupos = separarPorTarefa([conv('1', tarefa('login'))]).tarefas
    render(<SidebarTarefas {...base} onNovaConversa={onNovaConversa} grupos={grupos} estadoDe={() => 'fazendo'} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Nova conversa na tarefa LOGIN' })))
    expect(onNovaConversa).toHaveBeenCalledWith(grupos[0].tarefa)
  })
})

describe('SidebarTarefas — novidade', () => {
  it('tarefa não lida ganha a classe nao-lida', () => {
    const grupos = separarPorTarefa([conv('1', tarefa('login'))]).tarefas
    const { container } = render(
      <SidebarTarefas renderConv={() => <span />} onNovaConversa={vi.fn()} onAcao={vi.fn()} github ativaId={null} grupos={grupos} estadoDe={() => 'fazendo'} naoLida={() => true} />
    )
    expect(container.querySelector('.tarefa.nao-lida')).toBeTruthy()
  })
})
