import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { AjudaMemorias } from './AjudaMemorias'

describe('ajuda das memórias', () => {
  it('abre com o texto das três peças e a história do estudo; fecha com Esc', () => {
    render(<AjudaMemorias />)
    fireEvent.click(screen.getByRole('button', { name: 'Como funcionam as memórias' }))
    const janela = screen.getByRole('dialog', { name: 'Como funcionam as memórias' })
    for (const t of ['Memorista — quem escreve', 'Bibliotecário — quem organiza', 'Árvore de decisão — quem escolhe as memórias de cada mensagem', 'A história do estudo — de onde viemos e onde estamos'])
      expect(janela.textContent).toContain(t)
    // Os estudos completos ficam nas outras abas.
    fireEvent.click(screen.getByRole('tab', { name: 'Arquitetura completa' }))
    expect(janela.textContent).toContain('Arquitetura da seleção de memórias')
    fireEvent.click(screen.getByRole('tab', { name: 'Estudo de 28 a 30/11' }))
    expect(janela.textContent).toContain('Fim de semana de 28 a 30/11/2026')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
