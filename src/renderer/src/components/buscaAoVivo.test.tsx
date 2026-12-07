import { describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { BUSCA_RESULTADO_MS, passoDaBusca, useBuscaAtual } from './buscaAoVivo'
import { avisoDeMemoria, PainelMemorias } from './PainelMemorias'

const exec = (o: Partial<ExecucaoMonitor>): ExecucaoMonitor => ({ id: 'x', em: '', origem: 'mensagem', convId: 'c1', pedido: 'p', temConversa: true, estado: 'rodando', passos: [], ...o })

function ligar(): (e: ExecucaoMonitor) => void {
  const ouvintes = new Set<(e: ExecucaoMonitor) => void>()
  ;(window as unknown as { api: unknown }).api = {
    onMonitorMemorias: (cb: (e: ExecucaoMonitor) => void) => (ouvintes.add(cb), () => ouvintes.delete(cb))
  }
  return (e) => ouvintes.forEach((cb) => cb(e))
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

describe('painel de memórias — a árvore em miniatura', () => {
  it('rastro com ícones dos passos feitos e, no fim, as memórias que entraram', () => {
    const emitir = ligar()
    const { container } = render(<PainelMemorias titulos={new Map()} />)
    const passos = [
      { etapa: 'palavras-chave' as const, ms: 5, dados: { palavras: [{ palavra: 'zabbix' }] } },
      { etapa: 'tema' as const, ms: 9, dados: { tema: 'obs', por: 'busca', votos: { obs: 3 } } },
      { etapa: 'degrau' as const, ms: 20, dados: { degrau: 'observacao-fast', resultado: 'forte', memorias: 2, candidatas: [{ id: 'obs/a.md', chance: 0.93 }, { id: 'obs/b.md', chance: 0.6 }] } }
    ]
    act(() => emitir(exec({ passos })))
    // O degrau que parou mostra as melhores com a nota; os passos anteriores ficam no fio.
    expect(container.querySelectorAll('.mem-rastro')).toHaveLength(2)
    expect(container.querySelector('.mem-chips')?.textContent).toContain('0,93')
    act(() => emitir(exec({ passos, estado: 'pronto', enviadas: ['obs/a.md'], msTotal: 1200 })))
    expect(container.querySelector('.mem-passo.entra')?.textContent).toContain('achou 1 memória')
    expect(container.querySelectorAll('.mem-chip.escolhida')).toHaveLength(1)
    expect(container.querySelector('.mem-rastro.parou')).toBeTruthy()
  })

  it('passar o mouse numa memória mostra o caminho até ela; a última busca fica à mostra depois de terminar', () => {
    vi.useFakeTimers()
    const emitir = ligar()
    const { container } = render(<PainelMemorias titulos={new Map()} />)
    const passos = [
      { etapa: 'palavras-chave' as const, ms: 5, dados: { palavras: [{ palavra: 'zabbix' }] } },
      { etapa: 'degrau' as const, ms: 20, dados: { degrau: 'observacao-fast', resultado: 'forte', memorias: 1, candidatas: [{ id: 'obs/a.md', chance: 0.93 }] } }
    ]
    act(() => emitir(exec({ passos })))
    act(() => emitir(exec({ passos, estado: 'pronto', enviadas: ['obs/a.md'], msTotal: 1200 })))
    act(() => vi.advanceTimersByTime(BUSCA_RESULTADO_MS + 100))
    const caminho = container.querySelector('.mem-chip.escolhida .mem-caminho')
    expect(caminho?.getAttribute('role')).toBe('tooltip')
    expect(caminho?.querySelector('.mem-caminho-passo.aqui')?.textContent).toContain('0,93')
    expect(caminho?.textContent).toContain('entrou na mensagem')
    vi.useRealTimers()
  })

  it('aviso de memória gravada', () => {
    expect(avisoDeMemoria([{ titulo: 'Usar pnpm', nova: true }])).toBe('Nova memória: Usar pnpm')
    expect(avisoDeMemoria([{ titulo: 'Deploy', nova: false }])).toBe('Memória atualizada: Deploy')
    expect(avisoDeMemoria([{ titulo: 'A', nova: true }, { titulo: 'B', nova: true }, { titulo: 'C', nova: false }])).toBe('3 memórias gravadas: A, B…')
  })
})
