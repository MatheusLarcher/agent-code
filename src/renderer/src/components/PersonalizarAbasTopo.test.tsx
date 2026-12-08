import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MainTabs } from './MainTabs'
import { abaTopoVisivel, loadAbasTopo, saveAbasTopo } from './mainTabState'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('abas do topo personalizáveis', () => {
  it('padrão: todas; a escolha fica gravada', () => {
    expect(loadAbasTopo()).toEqual(['quadro', 'memorias'])
    saveAbasTopo(['memorias'])
    expect(loadAbasTopo()).toEqual(['memorias'])
    saveAbasTopo([])
    expect(loadAbasTopo()).toEqual([])
  })

  it('aba escondida aberta volta para a Conversa; Conversa e Escritório nunca somem', () => {
    expect(abaTopoVisivel('quadro', ['memorias'])).toBe('chat')
    expect(abaTopoVisivel('memorias', ['memorias'])).toBe('memorias')
    expect(abaTopoVisivel('office', [])).toBe('office')
  })

  it('esconde Quadro pelo menu; Conversa e Escritório aparecem travadas', () => {
    const onVisiveis = vi.fn()
    render(<MainTabs active="chat" onSelect={vi.fn()} visiveis={['quadro', 'memorias']} onVisiveis={onVisiveis} />)
    fireEvent.click(screen.getByRole('button', { name: 'Personalizar abas' }))
    const menu = screen.getByRole('dialog', { name: 'Abas do topo' })
    const caixas = menu.querySelectorAll('input[type=checkbox]')
    expect((caixas[0] as HTMLInputElement).disabled).toBe(true)
    expect((caixas[1] as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(caixas[2])
    expect(onVisiveis).toHaveBeenCalledWith(['memorias'])
  })

  it('só mostra as abas visíveis', () => {
    render(<MainTabs active="chat" onSelect={vi.fn()} visiveis={['memorias']} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent?.replace(/\d/g, '').trim())).toEqual(['Conversa', 'Escritório', 'Memórias'])
  })
})
