import { describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { BuscaResumida } from './ChatBusca'

const exec: ExecucaoMonitor = {
  id: 'x', em: '', origem: 'mensagem', convId: 'c1', pedido: 'o que eu decidi sobre o pregão?', temConversa: false, estado: 'pronto', msTotal: 60,
  arvore: { tema: 'gabarito', temaPor: 'busca', parouEm: 'medio', injetar: ['gabarito/pregao-continua.md'], duvida: [], precisaIA: false, msTotal: 60 },
  passos: [
    { etapa: 'tema', ms: 40, dados: { tema: 'gabarito', por: 'busca' } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'medio', memorias: 3, resultado: 'forte', candidatas: [{ id: 'gabarito/pregao-continua.md', chance: 0.91 }] } },
    { etapa: 'decisao', ms: 44, dados: { injetar: ['gabarito/pregao-continua.md'], precisaIA: false } }
  ],
  enviadas: ['gabarito/pregao-continua.md']
}

describe('busca simplificada na conversa', () => {
  it('uma linha com tempo, tema e quem decidiu; "ver busca" abre o degrau onde parou', () => {
    render(<BuscaResumida execucao={exec} />)
    expect(screen.getByText(/Achou 1 memória em < 1 seg · tema gabarito · decidiu sozinho \(medio\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /ver busca/ }))
    expect(screen.getByText(/PAROU AQUI/)).toBeTruthy()
    expect(screen.getAllByText(/pregao continua/).length).toBeGreaterThan(0)
  })

  it('sem busca para a mensagem, não mostra nada', () => {
    const { container } = render(<BuscaResumida execucao={undefined} />)
    expect(container.innerHTML).toBe('')
  })
})
