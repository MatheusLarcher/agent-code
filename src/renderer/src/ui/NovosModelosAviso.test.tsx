import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ModeloNovo } from '@shared/novosModelos'
import { INTERVALO_MS, NovosModelosAviso } from './NovosModelosAviso'

const OPUS: ModeloNovo = { id: 'claude-opus-5-6', nome: 'Claude Opus 5.6', lancadoEm: '2026-12-21T00:00:00Z' }
const SONNET: ModeloNovo = { id: 'claude-sonnet-5-6', nome: 'Claude Sonnet 5.6', lancadoEm: '2026-12-21T00:00:00Z' }

function instalar(...respostas: ModeloNovo[][]): ReturnType<typeof vi.fn> {
  const novosModelos = vi.fn(async () => respostas.shift() ?? [])
  ;(window as unknown as { api: unknown }).api = { novosModelos }
  return novosModelos
}

const montar = async (): Promise<void> => {
  render(<NovosModelosAviso />)
  await act(async () => {})
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete (window as unknown as { api?: unknown }).api
})

describe('NovosModelosAviso', () => {
  it('mostra os modelos novos com a data de lançamento', async () => {
    instalar([OPUS, SONNET])
    await montar()
    expect(screen.getByRole('dialog', { name: 'Saíram modelos novos do Claude' })).toBeTruthy()
    expect(screen.getByText('Claude Opus 5.6')).toBeTruthy()
    expect(screen.getByText('Claude Sonnet 5.6')).toBeTruthy()
    expect(screen.getAllByText('lançado em 21 de dez. de 2026')).toHaveLength(2)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Entendi' }))
  })

  it('fechar grava os avisados e eles não voltam', async () => {
    instalar([OPUS])
    await montar()
    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(JSON.parse(localStorage.getItem('agentcode.modelos.avisados') ?? '[]')).toEqual(['claude-opus-5-6'])
    cleanup()
    instalar([OPUS])
    await montar()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('id já avisado não aparece; Esc fecha', async () => {
    localStorage.setItem('agentcode.modelos.avisados', JSON.stringify(['claude-opus-5-6']))
    instalar([OPUS, SONNET])
    await montar()
    expect(screen.queryByText('Claude Opus 5.6')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Saiu um modelo novo do Claude' })).toBeTruthy()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('confere de novo depois de 2 h e junta ao que está aberto', async () => {
    vi.useFakeTimers()
    const api = instalar([OPUS], [OPUS, SONNET])
    await montar()
    expect(api).toHaveBeenCalledTimes(1)
    await act(async () => {
      vi.advanceTimersByTime(INTERVALO_MS - 1)
    })
    expect(api).toHaveBeenCalledTimes(1)
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(api).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Claude Opus 5.6')).toBeTruthy()
    expect(screen.getByText('Claude Sonnet 5.6')).toBeTruthy()
  })

  it('erro na checagem não abre nada', async () => {
    ;(window as unknown as { api: unknown }).api = { novosModelos: vi.fn(async () => { throw new Error('x') }) }
    await montar()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
