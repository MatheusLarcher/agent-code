import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { BUSCA_RESULTADO_MS, passoDaBusca, useBuscasAoVivo } from './buscaAoVivo'

const exec = (o: Partial<ExecucaoMonitor>): ExecucaoMonitor => ({ id: 'x', em: '', origem: 'mensagem', convId: 'c1', pedido: 'p', temConversa: true, estado: 'rodando', passos: [], ...o })

describe('passo da busca de memórias embaixo da conversa', () => {
  it('frase de cada passo da árvore e do resultado', () => {
    expect(passoDaBusca(exec({}))).toBe('Memórias: começando a busca')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: '2d' } }] }))).toBe('Memórias: tema 2d')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'degrau', ms: 1, dados: { degrau: 'curto' } }] }))).toBe('Memórias: olhando nível curto (até 7 dias)')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'decisao', ms: 1, dados: { precisaIA: true } }] }))).toBe('Memórias: nada forte, chamando a IA')
    expect(passoDaBusca(exec({ estado: 'pronto', enviadas: ['a.md', 'b.md'] }))).toBe('Memórias: achou 2 memórias')
  })

  it('ao vivo por conversa; terminada a busca, o resultado fica alguns segundos e some', () => {
    vi.useFakeTimers()
    let emitir: (e: ExecucaoMonitor) => void = () => undefined
    ;(window as unknown as { api: unknown }).api = { onMonitorMemorias: (cb: (e: ExecucaoMonitor) => void) => ((emitir = cb), () => undefined) }
    const { result } = renderHook(() => useBuscasAoVivo())
    act(() => emitir(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: 'gabarito' } }] })))
    expect(result.current.get('c1')).toBe('Memórias: tema gabarito')
    act(() => emitir(exec({ estado: 'pronto', enviadas: [] })))
    expect(result.current.get('c1')).toBe('Memórias: nenhuma precisou entrar')
    act(() => vi.advanceTimersByTime(BUSCA_RESULTADO_MS + 10))
    expect(result.current.has('c1')).toBe(false)
    act(() => emitir(exec({ origem: 'subagente', convId: 'c2' }))) // subagente não aparece na lista
    expect(result.current.has('c2')).toBe(false)
    vi.useRealTimers()
  })
})
