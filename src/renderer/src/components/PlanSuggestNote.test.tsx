import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlanSuggestContext, PlanSuggestNote } from './PlanSuggestNote'

const card = (choice?: 'plan' | 'here') => ({ kind: 'plan-suggest' as const, id: 's1', motivo: 'Sistema novo com várias telas', ...(choice ? { choice } : {}) })

describe('cartão "Planejar antes de fazer?"', () => {
  it('mostra o motivo e os dois botões; o clique responde e some com os botões', () => {
    const answer = vi.fn()
    render(<PlanSuggestContext.Provider value={answer}><PlanSuggestNote m={card()} /></PlanSuggestContext.Provider>)
    expect(screen.getByText('Sistema novo com várias telas')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Planejar' }))
    expect(answer).toHaveBeenCalledWith('s1', 'plan')
    expect(screen.queryByRole('button', { name: 'Fazer aqui' })).toBeNull()
    expect(screen.getByText('Enviado ao Planejamento')).toBeTruthy()
  })

  it('já respondido: só a linha da escolha; sem o contexto (prévia), sem botões', () => {
    const { unmount } = render(<PlanSuggestNote m={card('here')} />)
    expect(screen.getByText('Você escolheu fazer aqui')).toBeTruthy()
    unmount()
    render(<PlanSuggestNote m={card()} />)
    expect(screen.getByText('Sistema novo com várias telas')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
