// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { AVISO_ABERTO_MS, AvisoControle } from './AvisoControle'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AvisoControle', () => {
  it('um só "!"; abre a cada envio e volta a encolher sozinho', () => {
    vi.useFakeTimers()
    const { container, rerender } = render(<AvisoControle windows pulso={0} onDesativar={() => {}} />)
    const pilula = (): Element => container.querySelector('.aviso-controle')!
    expect(container.querySelectorAll('.aviso-controle-sinal')).toHaveLength(1)
    expect(pilula().classList.contains('aberto')).toBe(false)

    rerender(<AvisoControle windows pulso={1} onDesativar={() => {}} />)
    expect(pilula().classList.contains('aberto')).toBe(true)
    act(() => { vi.advanceTimersByTime(AVISO_ABERTO_MS + 10) })
    expect(pilula().classList.contains('aberto')).toBe(false)
  })

  it('sem controle nem administrador, nada aparece', () => {
    const { container } = render(<AvisoControle windows={false} pulso={0} />)
    expect(container.firstChild).toBeNull()
  })
})
