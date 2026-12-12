import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../../shared/ipc'
import { createIdleCompactor } from './idleCompaction'

const result = (contextTokens: number, isError = false): ChatEvent =>
  ({ kind: 'result', id: 'r', isError, text: '', durationMs: 1, contextTokens }) as ChatEvent

describe('createIdleCompactor', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = (threshold: number | null = 200_000) => {
    const compact = vi.fn()
    return { compact, c: createIdleCompactor({ delayMs: 1000, threshold: () => threshold, compact }) }
  }

  it('turno acima do limiar e conversa parada: compacta depois da espera', () => {
    const { c, compact } = setup()
    c.observe('a', result(210_000))
    vi.advanceTimersByTime(999)
    expect(compact).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(compact).toHaveBeenCalledWith('a')
  })

  it('abaixo do limiar, turno com erro ou conversa sem limiar: nada', () => {
    const { c, compact } = setup()
    c.observe('a', result(199_999))
    c.observe('b', result(300_000, true))
    const semLimiar = setup(null)
    semLimiar.c.observe('a', result(300_000))
    vi.advanceTimersByTime(5000)
    expect(compact).not.toHaveBeenCalled()
    expect(semLimiar.compact).not.toHaveBeenCalled()
  })

  it('turno novo recomeça a espera; descartar a conversa cancela', () => {
    const { c, compact } = setup()
    c.observe('a', result(210_000))
    vi.advanceTimersByTime(900)
    c.observe('a', result(215_000))
    vi.advanceTimersByTime(900)
    expect(compact).not.toHaveBeenCalled()
    c.dispose('a')
    vi.advanceTimersByTime(5000)
    expect(compact).not.toHaveBeenCalled()
  })

  it('compactação que não baixou o contexto não dispara outra em seguida', () => {
    const { c, compact } = setup()
    c.observe('a', result(210_000))
    vi.advanceTimersByTime(1000)
    c.observe('a', result(210_000))
    vi.advanceTimersByTime(5000)
    expect(compact).toHaveBeenCalledTimes(1)
    c.observe('a', result(220_000))
    vi.advanceTimersByTime(1000)
    expect(compact).toHaveBeenCalledTimes(2)
  })
})
