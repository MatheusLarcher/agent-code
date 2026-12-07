import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import type { BoardItem } from '../../../shared/ipc'
import { SinoDoQuadro, useNaoLidos } from './SinoDoQuadro'
import { instantaneo } from './quadroNaoLidos'

function card(over: Partial<BoardItem> = {}): BoardItem {
  return {
    id: 'a', projectId: 'p', projectCwd: 'C:/p', conversationId: 'c', origin: 'agent', sourceId: 'pedido:1', sourceTitle: 'Tela de login',
    sourceStatus: 'in_progress', activeForm: null, seq: 0, poTitle: null, poNote: null, poStatus: null, poReason: null, poAt: null,
    dismissedAt: null, revision: 1, createdAt: '', updatedAt: '', ...over
  }
}
afterEach(() => localStorage.clear())

describe('useNaoLidos', () => {
  it('primeira abertura: tudo conta como visto (nada em negrito)', () => {
    const { result } = renderHook(() => useNaoLidos([card()], null))
    expect(result.current.mudancas).toEqual([])
  })

  it('mudança depois de visto fica não lida; abrir o cartão marca como visto', () => {
    localStorage.setItem('agentcode.quadro.vistos', JSON.stringify({ a: instantaneo(card()) }))
    const concluido = card({ poStatus: 'completed' })
    const { result, rerender } = renderHook(({ sel }) => useNaoLidos([concluido], sel), { initialProps: { sel: null as BoardItem | null } })
    expect(result.current.naoLido('a')).toBe(true)
    rerender({ sel: concluido })
    expect(result.current.naoLido('a')).toBe(false)
  })
})

describe('SinoDoQuadro', () => {
  it('mostra a contagem e, ao clicar, a lista; clicar num item abre o cartão', () => {
    const onAbrir = vi.fn()
    render(<SinoDoQuadro mudancas={[{ id: 'a', tipo: 'concluido', titulo: 'Tela', texto: '✓ Concluído: Tela' }]} onAbrir={onAbrir} />)
    const sino = screen.getByRole('button', { name: '1 mudança no quadro' })
    act(() => fireEvent.click(sino))
    act(() => fireEvent.click(screen.getByText('✓ Concluído: Tela')))
    expect(onAbrir).toHaveBeenCalledWith('a')
  })

  it('sem mudanças: sino sem contagem e lista com "Nada novo"', () => {
    render(<SinoDoQuadro mudancas={[]} onAbrir={() => undefined} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Nada novo no quadro' })))
    expect(screen.getByText('Nada novo no quadro desde a última vez que você olhou.')).toBeTruthy()
  })
})
