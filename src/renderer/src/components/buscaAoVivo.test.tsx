import { describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { BUSCA_RESULTADO_MS, passoDaBusca, useBuscaAtual } from './buscaAoVivo'
import { PainelMemorias } from './PainelMemorias'

const exec = (o: Partial<ExecucaoMonitor>): ExecucaoMonitor => ({ id: 'x', em: '', origem: 'mensagem', convId: 'c1', pedido: 'p', temConversa: true, estado: 'rodando', passos: [], ...o })

function ligar(): (e: ExecucaoMonitor) => void {
  let emitir: (e: ExecucaoMonitor) => void = () => undefined
  ;(window as unknown as { api: unknown }).api = { onMonitorMemorias: (cb: (e: ExecucaoMonitor) => void) => ((emitir = cb), () => undefined) }
  return (e) => emitir(e)
}

describe('painel de memórias no fundo da barra lateral', () => {
  it('frase de cada passo da árvore e do resultado', () => {
    expect(passoDaBusca(exec({}))).toBe('começando a busca')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: '2d' } }] }))).toBe('tema 2d')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'degrau', ms: 1, dados: { degrau: 'curto' } }] }))).toBe('olhando nível curto (até 7 dias)')
    expect(passoDaBusca(exec({ passos: [{ etapa: 'decisao', ms: 1, dados: { precisaIA: true } }] }))).toBe('nada forte, chamando a IA')
    expect(passoDaBusca(exec({ estado: 'pronto', enviadas: ['a.md', 'b.md'] }))).toBe('achou 2 memórias')
  })

  it('um passo por vez; repetido não troca; o resultado fica alguns segundos e some', () => {
    vi.useFakeTimers()
    const emitir = ligar()
    const { result } = renderHook(() => useBuscaAtual())
    act(() => emitir(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: 'gabarito' } }] })))
    const primeiro = result.current
    expect(primeiro?.texto).toBe('tema gabarito')
    act(() => emitir(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: 'gabarito' } }] })))
    expect(result.current).toBe(primeiro)
    act(() => emitir(exec({ estado: 'pronto', enviadas: [] })))
    expect(result.current?.texto).toBe('nenhuma precisou entrar')
    act(() => vi.advanceTimersByTime(BUSCA_RESULTADO_MS + 10))
    expect(result.current).toBeNull()
    act(() => emitir(exec({ origem: 'subagente', convId: 'c2' }))) // subagente não aparece
    expect(result.current).toBeNull()
    vi.useRealTimers()
  })

  it('o painel mostra a conversa e troca a linha (a antiga sai, a nova entra)', () => {
    const emitir = ligar()
    const { container } = render(<PainelMemorias titulos={new Map([['c1', 'Conversa A']])} />)
    expect(screen.getByText('aguardando uma mensagem')).toBeTruthy()
    act(() => emitir(exec({ passos: [{ etapa: 'tema', ms: 1, dados: { tema: 'gabarito' } }] })))
    expect(screen.getByText('Conversa A')).toBeTruthy()
    expect(container.querySelector('.mem-passo.entra')?.textContent).toContain('tema gabarito')
    expect(container.querySelector('.mem-passo.sai')?.textContent).toContain('aguardando uma mensagem')
  })
})
