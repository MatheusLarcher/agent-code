import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BotaoSegurar } from './BotaoSegurar'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const botao = (): HTMLElement => screen.getByRole('button', { name: /Segure para confirmar/ })

describe('BotaoSegurar', () => {
  it('soltar antes dos 2 s cancela; segurar 2 s confirma uma vez só', () => {
    vi.useFakeTimers()
    const onConfirmar = vi.fn()
    render(<BotaoSegurar onConfirmar={onConfirmar} />)
    fireEvent.pointerDown(botao(), { button: 0, pointerId: 1 })
    act(() => void vi.advanceTimersByTime(1900))
    fireEvent.pointerUp(botao(), { button: 0, pointerId: 1 })
    act(() => void vi.advanceTimersByTime(500))
    expect(onConfirmar).not.toHaveBeenCalled()

    fireEvent.pointerDown(botao(), { button: 0, pointerId: 1 })
    act(() => void vi.advanceTimersByTime(2000))
    expect(onConfirmar).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe('Confirmado.')
    // Já confirmado: segurar de novo não dispara outra vez.
    fireEvent.pointerDown(botao(), { button: 0, pointerId: 1 })
    act(() => void vi.advanceTimersByTime(2000))
    expect(onConfirmar).toHaveBeenCalledTimes(1)
  })

  it('clique não confirma; pelo teclado, Enter solto cedo cancela e Espaço segurado confirma', () => {
    vi.useFakeTimers()
    const onConfirmar = vi.fn()
    render(<BotaoSegurar onConfirmar={onConfirmar} />)
    fireEvent.click(botao())
    act(() => void vi.advanceTimersByTime(3000))
    expect(onConfirmar).not.toHaveBeenCalled()

    fireEvent.keyDown(botao(), { key: 'Enter' })
    act(() => void vi.advanceTimersByTime(1000))
    expect(screen.getByRole('status').textContent).toContain('Segurando')
    fireEvent.keyUp(botao(), { key: 'Enter' })
    act(() => void vi.advanceTimersByTime(2000))
    expect(onConfirmar).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('')

    fireEvent.keyDown(botao(), { key: ' ' })
    act(() => void vi.advanceTimersByTime(1500))
    // A repetição automática da tecla não reinicia a contagem.
    fireEvent.keyDown(botao(), { key: ' ', repeat: true })
    act(() => void vi.advanceTimersByTime(500))
    expect(onConfirmar).toHaveBeenCalledTimes(1)
  })

  it('desabilitado não começa a contar', () => {
    vi.useFakeTimers()
    const onConfirmar = vi.fn()
    render(<BotaoSegurar onConfirmar={onConfirmar} disabled />)
    fireEvent.pointerDown(botao(), { button: 0, pointerId: 1 })
    act(() => void vi.advanceTimersByTime(3000))
    expect(onConfirmar).not.toHaveBeenCalled()
  })
})
