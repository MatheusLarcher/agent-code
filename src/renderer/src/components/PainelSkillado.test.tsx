import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import type { EventoSkilladoTela } from '@shared/skillado'
import { PainelSkillado } from './PainelSkillado'

function ligar(): (e: EventoSkilladoTela) => void {
  const ouvintes = new Set<(e: EventoSkilladoTela) => void>()
  ;(window as unknown as { api: unknown }).api = { onSkillado: (cb: (e: EventoSkilladoTela) => void) => (ouvintes.add(cb), () => ouvintes.delete(cb)) }
  return (e) => ouvintes.forEach((cb) => cb(e))
}
const ev = (o: Partial<EventoSkilladoTela>): EventoSkilladoTela => ({ convId: 'c1', estado: 'pronto', indicar: [], carregar: null, carregou: false, fixadas: [], naConversa: [], motivo: '', ms: 0, passos: [], ...o })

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

describe('ligar uma recomendada e ver o processo', () => {
  it('"ligar" no painel chama o app com a conversa e a skill', async () => {
    const { fireEvent } = await import('@testing-library/react')
    const emitir = ligar()
    const fixarSkill = vi.fn(async () => true)
    ;(window as unknown as { api: Record<string, unknown> }).api.fixarSkill = fixarSkill
    render(<PainelSkillado titulos={new Map()} />)
    act(() => emitir(ev({ indicar: ['ux-writing'] })))
    fireEvent.click(screen.getByRole('button', { name: 'ligar' }))
    expect(fixarSkill).toHaveBeenCalledWith('c1', 'ux-writing')
    act(() => emitir(ev({ indicar: ['ux-writing'], fixadas: ['ux-writing'] })))
    expect(screen.getByText('na próxima')).toBeTruthy()
  })

  it('aba Memórias mostra os passos da escolha da conversa', async () => {
    const { ProcessoSkillado } = await import('../monitorMemorias/ProcessoSkillado')
    const emitir = ligar()
    ;(window as unknown as { api: Record<string, unknown> }).api.skilladoUltimo = async () => null
    render(<ProcessoSkillado convId="c1" />)
    act(() =>
      emitir(
        ev({
          indicar: ['frontend-design'], carregar: 'frontend-design', carregou: true, ms: 3000,
          passos: [
            { etapa: 'historico', ms: 40, texto: 'pedidos parecidos seus usaram', skills: [{ nome: 'frontend-design', nota: 2 }] },
            { etapa: 'modelo', ms: 2900, texto: 'tela nova', skills: [{ nome: 'frontend-design' }] },
            { etapa: 'trava', ms: 2901, texto: 'regra sua: "Tela"', skills: [{ nome: 'frontend-design' }] },
            { etapa: 'resultado', ms: 2902, texto: 'manual junto do pedido' }
          ]
        })
      )
    )
    expect(screen.getByText('Seu histórico')).toBeTruthy()
    expect(screen.getByText('2×')).toBeTruthy()
    expect(screen.getByText('regra sua: "Tela"')).toBeTruthy()
    expect(screen.getAllByText('carregada').length).toBeGreaterThan(0)
  })
})

describe('skill já na conversa', () => {
  it('não oferece "ligar" de novo: mostra "na conversa"', () => {
    const emitir = ligar()
    render(<PainelSkillado titulos={new Map()} />)
    act(() => emitir(ev({ indicar: ['postgres-patterns', 'database-schema-designer'], naConversa: ['database-schema-designer'] })))
    expect(screen.getByText('na conversa')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'ligar' })).toHaveLength(1)
    // "na conversa" não usa o verde de carregada/ligada.
    expect(screen.getByText('na conversa').closest('li')?.className).toContain('na-conversa')
    expect(screen.getByText('na conversa').closest('li')?.className).not.toContain('escolhida')
  })
})
