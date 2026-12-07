import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { Conversation } from '../types'
import { ProjetoNaBarra, iniciaisDoProjeto, quandoCurto } from './ProjetoNaBarra'

const agora = Date.parse('2026-12-07T12:00:00Z')
const tarefa = { nome: 'Tela de login', slug: 'tela', branch: 'tarefa/tela', pasta: 'C:/p.tarefas/tela', base: 'main', criadaEm: 0 }
const conv = (id: string, over: Partial<Conversation> = {}) =>
  ({ id, title: `conversa ${id}`, cwd: 'C:/p', messages: [], updatedAt: agora - 5 * 60_000, ...over }) as unknown as Conversation

function props(over: Partial<Parameters<typeof ProjetoNaBarra>[0]> = {}) {
  return {
    path: 'C:/p',
    nome: 'medstone-main',
    convs: [conv('1'), conv('2', { tarefa })],
    aberto: true,
    onAlternar: vi.fn(),
    agora,
    ocupadas: new Set<string>(),
    ativaId: null,
    renderConv: (c: Conversation) => <div key={c.id}>{c.title}</div>,
    sinais: <span>sinais</span>,
    onNovaConversa: vi.fn(),
    tarefas: {
      estadoDe: () => 'fazendo' as const,
      onNovaTarefa: vi.fn(),
      onNovaConversa: vi.fn(),
      onAcao: vi.fn(),
      github: () => true
    },
    ...over
  }
}

describe('ProjetoNaBarra', () => {
  it('iniciais e hora curta', () => {
    expect(iniciaisDoProjeto('medstone-main')).toBe('MM')
    expect(iniciaisDoProjeto('Carteira')).toBe('CA')
    expect(quandoCurto(agora - 20_000, agora)).toBe('agora')
    expect(quandoCurto(agora - 5 * 60_000, agora)).toBe('5 min')
    expect(quandoCurto(agora - 3 * 3_600_000, agora)).toBe('3 h')
    expect(quandoCurto(agora - 2 * 86_400_000, agora)).toBe('2 d')
  })

  it('cabeçalho com selo e nome; embaixo a linha "main" com as conversas sem tarefa, e a tarefa à parte', () => {
    render(<ProjetoNaBarra {...props()} />)
    expect(screen.getByText('MM')).toBeTruthy()
    expect(screen.getByText('medstone-main')).toBeTruthy()
    expect(screen.getByText('main')).toBeTruthy()
    expect(screen.getByText('conversa 1')).toBeTruthy()
    expect(screen.getByText('Tela de login')).toBeTruthy()
    expect(screen.queryByText('conversa 2')).toBeNull()
  })

  it('recolher a "main" esconde as conversas; o projeto fechado não mostra linhas', () => {
    const { rerender } = render(<ProjetoNaBarra {...props()} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: /^main/ })))
    expect(screen.queryByText('conversa 1')).toBeNull()
    rerender(<ProjetoNaBarra {...props({ aberto: false })} />)
    expect(screen.queryByText('main')).toBeNull()
  })

  it('com logo mostra a imagem no lugar das iniciais; botão direito troca a logo', () => {
    const onTrocarLogo = vi.fn()
    const { container } = render(<ProjetoNaBarra {...props({ icone: 'data:image/png;base64,AAAA', onTrocarLogo })} />)
    expect(container.querySelector('.projeto-selo img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA')
    expect(screen.queryByText('MM')).toBeNull()
    act(() => fireEvent.contextMenu(screen.getByText('medstone-main')))
    expect(onTrocarLogo).toHaveBeenCalledWith('C:/p')
  })

  it('logo que não carrega cai nas iniciais', () => {
    const { container } = render(<ProjetoNaBarra {...props({ icone: 'data:image/png;base64,quebrada' })} />)
    act(() => fireEvent.error(container.querySelector('.projeto-selo img')!))
    expect(screen.getByText('MM')).toBeTruthy()
  })

  it('"Nova tarefa" e "Nova conversa" chamam o app com a pasta do projeto', () => {
    const p = props()
    render(<ProjetoNaBarra {...p} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Nova tarefa' })))
    expect(p.tarefas.onNovaTarefa).toHaveBeenCalledWith('C:/p')
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Nova conversa em medstone-main' })))
    expect(p.onNovaConversa).toHaveBeenCalledWith('C:/p')
  })
})

describe('ProjetoNaBarra — projeto só local', () => {
  it('local: rótulo "local" e classe de outra cor', () => {
    const { container } = render(<ProjetoNaBarra {...props({ local: true })} />)
    expect(screen.getByText('local')).toBeTruthy()
    expect(container.querySelector('.projeto-projeto.local')).toBeTruthy()
  })
  it('do GitHub: sem rótulo', () => {
    render(<ProjetoNaBarra {...props({ local: false })} />)
    expect(screen.queryByText('local')).toBeNull()
  })
})
