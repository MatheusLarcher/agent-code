import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { PersonalizarPainel } from './PersonalizarPainel'

describe('PersonalizarPainel', () => {
  it('botão "Personalizar" abre o catálogo com cada painel marcado ou não', () => {
    render(<PersonalizarPainel abas={['arquivos', 'preview']} onMudar={vi.fn()} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Personalizar painel' })))
    expect((screen.getByRole('checkbox', { name: 'Arquivos' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'Scrum Master' }) as HTMLInputElement).checked).toBe(false)
  })
  it('marcar liga o painel; ↑ muda a ordem', () => {
    const onMudar = vi.fn()
    render(<PersonalizarPainel abas={['arquivos', 'preview']} onMudar={onMudar} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Personalizar painel' })))
    act(() => fireEvent.click(screen.getByRole('checkbox', { name: 'Scrum Master' })))
    expect(onMudar).toHaveBeenLastCalledWith(['arquivos', 'preview', 'scrum'])
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Subir Preview' })))
    expect(onMudar).toHaveBeenLastCalledWith(['preview', 'arquivos'])
  })
  it('o último painel ligado não pode ser desmarcado', () => {
    render(<PersonalizarPainel abas={['arquivos']} onMudar={vi.fn()} />)
    act(() => fireEvent.click(screen.getByRole('button', { name: 'Personalizar painel' })))
    expect((screen.getByRole('checkbox', { name: 'Arquivos' }) as HTMLInputElement).disabled).toBe(true)
  })
})
