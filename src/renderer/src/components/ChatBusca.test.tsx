import { describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { DegrausDaBusca, etapasDaMemoria, resumoDaBusca, useBuscasDaConversa } from './ChatBusca'

const exec: ExecucaoMonitor = {
  id: 'x', em: '2026-11-30T10:00:00.000Z', origem: 'mensagem', convId: 'c1', pedido: 'o que eu decidi sobre o pregão?', temConversa: false, estado: 'pronto', msTotal: 60,
  arvore: { tema: 'gabarito', temaPor: 'busca', parouEm: 'medio', injetar: ['gabarito/pregao-continua.md'], duvida: [], precisaIA: false, msTotal: 60 },
  passos: [
    { etapa: 'tema', ms: 40, dados: { tema: 'gabarito', por: 'busca' } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'medio', memorias: 3, resultado: 'forte', candidatas: [{ id: 'gabarito/pregao-continua.md', chance: 0.91 }] } },
    { etapa: 'decisao', ms: 44, dados: { injetar: ['gabarito/pregao-continua.md'], precisaIA: false } }
  ],
  enviadas: ['gabarito/pregao-continua.md']
}

describe('busca de memórias na conversa', () => {
  it('linha com tempo, tema e quem decidiu; degraus com onde parou', () => {
    expect(resumoDaBusca(exec)).toBe('Achou 1 memória em < 1 seg · tema gabarito · decidiu sozinho (medio)')
    render(<DegrausDaBusca execucao={exec} />)
    expect(screen.getByText(/PAROU AQUI/)).toBeTruthy()
    expect(screen.getAllByText(/pregao continua/).length).toBeGreaterThan(0)
  })

  it('etapas da árvore até a memória (balão): tema → degrau com a chance desta memória, ou a IA; null se não veio da busca', () => {
    const etapas = etapasDaMemoria(exec, 'gabarito\\pregao-continua.md')!
    expect(etapas.map((e) => e.titulo)).toEqual(['Tema', 'Médio (até 60 dias)', 'Decisão', 'Entrou no prompt'])
    expect(etapas[1]).toMatchObject({ texto: 'esta memória: chance 0,91 — com certeza, parou aqui', destaque: true, tempo: '< 1 seg' })
    const pelaIA: ExecucaoMonitor = { ...exec, msTotal: 2500, ia: { modelo: 'claude-sonnet-5-5', candidatas: ['a.md', 'gabarito/pregao-continua.md'], escolhidas: ['gabarito/pregao-continua.md'], ms: 2400 } }
    expect(etapasDaMemoria(pelaIA, 'gabarito/pregao-continua.md')!.find((e) => e.titulo.startsWith('IA'))).toMatchObject({ texto: 'escolheu esta entre 2 candidatas', tempo: '2,5 seg', destaque: true })
    expect(etapasDaMemoria(exec, 'outra/lida-pelo-agente.md')).toBeNull()
  })

  it('liga cada busca à mensagem; o mesmo texto repetido casa de trás para a frente', async () => {
    const b1 = { ...exec, id: 'b1', pedido: 'continua', em: '2026-11-30T10:00:00.000Z' }
    const b2 = { ...exec, id: 'b2', pedido: 'continua', em: '2026-11-30T10:05:00.000Z' }
    const b3 = { ...exec, id: 'b3', pedido: 'outra coisa', em: '2026-11-30T10:06:00.000Z' }
    const getMonitorMemorias = vi.fn(async () => [b1, b2, b3])
    ;(window as unknown as { api: unknown }).api = { getMonitorMemorias, onMonitorMemorias: () => () => undefined }
    const usuarios = [{ id: 'u1', text: 'continua' }, { id: 'u2', text: 'Continua' }, { id: 'u3', text: 'outra coisa' }]
    const { result } = renderHook(() => useBuscasDaConversa('c1', usuarios))
    await waitFor(() => expect(result.current.size).toBe(3))
    expect(getMonitorMemorias).toHaveBeenCalledWith('c1') // as da conversa, do disco
    expect(result.current.get('u1')?.id).toBe('b1')
    expect(result.current.get('u2')?.id).toBe('b2')
    expect(result.current.get('u3')?.id).toBe('b3')
  })
})
