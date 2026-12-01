import { describe, expect, it } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import type { EventoSkilladoTela } from '@shared/skillado'
import { PainelSkillado } from './PainelSkillado'

function ligar(): (e: EventoSkilladoTela) => void {
  const ouvintes = new Set<(e: EventoSkilladoTela) => void>()
  ;(window as unknown as { api: unknown }).api = { onSkillado: (cb: (e: EventoSkilladoTela) => void) => (ouvintes.add(cb), () => ouvintes.delete(cb)) }
  return (e) => ouvintes.forEach((cb) => cb(e))
}
const ev = (o: Partial<EventoSkilladoTela>): EventoSkilladoTela => ({ convId: 'c1', estado: 'pronto', indicar: [], carregar: null, carregou: false, motivo: '', ms: 0, ...o })

describe('painel do Skillado', () => {
  it('pensando → indicadas, com a carregada marcada; sem skill diz que não precisou', () => {
    const emitir = ligar()
    const { container } = render(<PainelSkillado titulos={new Map([['c1', 'Conversa A']])} />)
    expect(screen.getByText('aguardando uma mensagem')).toBeTruthy()
    act(() => emitir(ev({ estado: 'pensando' })))
    expect(screen.getByText('escolhendo as skills')).toBeTruthy()
    act(() => emitir(ev({ indicar: ['frontend-design', 'ux-writing'], carregar: 'frontend-design', carregou: true, ms: 3900 })))
    expect(screen.getByText('indicou 2 skills')).toBeTruthy()
    expect(container.querySelector('.mem-chip.escolhida')?.textContent).toContain('frontend-design')
    expect(screen.getByText('3,9 s')).toBeTruthy()
    act(() => emitir(ev({ indicar: [] })))
    expect(screen.getByText('nenhuma skill para este pedido')).toBeTruthy()
  })

  it('"teria carregado" (observação) não marca como carregada', () => {
    const emitir = ligar()
    const { container } = render(<PainelSkillado titulos={new Map()} />)
    act(() => emitir(ev({ indicar: ['frontend-design'], carregar: 'frontend-design', carregou: false })))
    expect(container.querySelector('.mem-chip.escolhida')).toBeNull()
  })
})
