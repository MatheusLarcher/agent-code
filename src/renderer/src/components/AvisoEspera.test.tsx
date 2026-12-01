import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { AvisoEspera as Aviso } from '@shared/poEspera'
import { AvisoEspera } from './AvisoEspera'

describe('aviso do PO antes de rodar', () => {
  it('mostra os cartões da conversa aberta; Concluir e Dispensar usam o quadro; Continua esperando só esconde', async () => {
    let emitir: (a: Aviso) => void = () => undefined
    const boardMove = vi.fn(async () => ({ ok: true }))
    const boardDismiss = vi.fn(async () => null)
    ;(window as unknown as { api: unknown }).api = { onPoAvisoEspera: (cb: (a: Aviso) => void) => ((emitir = cb), () => undefined), boardMove, boardDismiss }
    render(<AvisoEspera convId="c1" />)
    act(() => emitir({ convId: 'outra', itens: [{ cardId: 'x', titulo: 'De outra conversa', horas: 50, sinal: 'parado', motivo: 'm' }] }))
    expect(screen.queryByText('De outra conversa')).toBeNull()
    act(() =>
      emitir({
        convId: 'c1',
        itens: [
          { cardId: 'a', titulo: 'Desligar o servidor de teste', horas: 73, sinal: 'resolvido', motivo: 'o servidor já foi desligado', ia: true },
          { cardId: 'b', titulo: 'Trocar os botões', horas: 72, sinal: 'parado', motivo: 'espera você há 72 h' },
          { cardId: 'c', titulo: 'Cartão velho', horas: 90, sinal: 'obsoleto', motivo: 'a decisão mudou', ia: true }
        ]
      })
    )
    expect(screen.getByText(/3 cartões esperam você · 2 parecem resolvidos ou obsoletos/)).toBeTruthy()
    const linha = (t: string) => screen.getByText(t).closest('li') as HTMLElement
    fireEvent.click(linha('Desligar o servidor de teste').querySelector('button')!) // Concluir
    expect(boardMove).toHaveBeenCalledWith('a', 'completed')
    fireEvent.click(screen.getAllByText('Dispensar')[1]) // o do "Cartão velho"
    expect(boardDismiss).toHaveBeenCalledWith('c', true)
    fireEvent.click(screen.getByText('Continua esperando'))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
