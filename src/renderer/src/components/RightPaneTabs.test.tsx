import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RightPaneTabs } from './RightPaneTabs'

afterEach(cleanup)

describe('RightPaneTabs', () => {
  it('padrão: Preview, Memórias e Skillado; o Quadro só se o usuário escolher', () => {
    const onSelect = vi.fn()
    render(<RightPaneTabs active="preview" onSelect={onSelect} onCollapse={vi.fn()} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Preview', 'Memórias', 'Skillado'])
    expect(screen.queryByRole('tab', { name: /Quadro/ })).toBeNull()
    expect(screen.getByRole('tab', { name: /Preview/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: /Memórias/ }))
    expect(onSelect).toHaveBeenCalledWith('memorias')
  })

  it('mostra as abas escolhidas, na ordem — o Quadro incluído', () => {
    const onSelect = vi.fn()
    render(<RightPaneTabs active="arquivos" onSelect={onSelect} onCollapse={vi.fn()} abas={['arquivos', 'board', 'po', 'integracoes']} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Arquivos', 'Quadro', 'PO', 'Integrações'])
    fireEvent.click(screen.getByRole('tab', { name: /Quadro/ }))
    expect(onSelect).toHaveBeenCalledWith('board')
  })

  it('recolher o painel chama onCollapse', () => {
    const onCollapse = vi.fn()
    render(<RightPaneTabs active="scrum" onSelect={vi.fn()} onCollapse={onCollapse} />)
    fireEvent.click(screen.getByRole('button', { name: 'Recolher painel' }))
    expect(onCollapse).toHaveBeenCalledTimes(1)
  })
})
