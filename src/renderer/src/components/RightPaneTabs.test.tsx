import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RightPaneTabs } from './RightPaneTabs'

afterEach(cleanup)

describe('RightPaneTabs', () => {
  it('padrão: Preview, Memórias e Skillado; o Quadro não mora mais aqui', () => {
    const onSelect = vi.fn()
    render(<RightPaneTabs active="preview" onSelect={onSelect} onCollapse={vi.fn()} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Preview', 'Memórias', 'Skillado'])
    expect(screen.queryByRole('tab', { name: /Quadro/ })).toBeNull()
    expect(screen.getByRole('tab', { name: /Preview/ }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: /Memórias/ }))
    expect(onSelect).toHaveBeenCalledWith('memorias')
  })

  it('mostra as abas escolhidas, na ordem, e ignora as que não existem mais', () => {
    render(<RightPaneTabs active="arquivos" onSelect={vi.fn()} onCollapse={vi.fn()} abas={['arquivos', 'board', 'po', 'integracoes']} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Arquivos', 'PO', 'Integrações'])
  })

  it('recolher o painel chama onCollapse', () => {
    const onCollapse = vi.fn()
    render(<RightPaneTabs active="scrum" onSelect={vi.fn()} onCollapse={onCollapse} />)
    fireEvent.click(screen.getByRole('button', { name: 'Recolher painel' }))
    expect(onCollapse).toHaveBeenCalledTimes(1)
  })
})
