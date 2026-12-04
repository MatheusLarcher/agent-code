import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { aheadText, behindText, dirtyText } from '@shared/gitSignalTexts'
import { client } from '../app/runtime'
import { resetApp } from '../app/testSupport'
import { HttpError } from '../core/net'
import { handleBack } from '../shell/backButton'
import { GitSignalsButton } from './GitSignalsButton'
import { GIT_SIGNALS_REFRESH_MS, parseGitSignals } from './useGitSignals'

const CWD = '/home/u/agent-code'
let reply: unknown
let request: MockInstance

const flush = (): Promise<void> => act(async () => {})
const signalsButton = (): HTMLElement | null => document.querySelector('button.git-signals')

describe('textos dos sinais do git', () => {
  it('singular e plural como no PC', () => {
    expect(dirtyText(1)).toBe('1 arquivo alterado ainda não salvo (sem commit).')
    expect(dirtyText(3)).toBe('3 arquivos alterados ainda não salvos (sem commit).')
    expect(aheadText(1)).toBe('1 salvamento ainda não enviado (push pendente).')
    expect(aheadText(2)).toBe('2 salvamentos ainda não enviados (push pendente).')
    expect(behindText(1)).toBe('1 atualização no GitHub para baixar (pull).')
    expect(behindText(4)).toBe('4 atualizações no GitHub para baixar (pull).')
  })

  it('resposta estranha da ponte vira nada ou zero', () => {
    expect(parseGitSignals(null)).toBeNull()
    expect(parseGitSignals({ signals: null })).toBeNull()
    expect(parseGitSignals({ signals: { changed: -1, ahead: '2', behind: 1.5 } })).toEqual({ changed: 0, ahead: 0, behind: 0 })
  })
})

describe('GitSignalsButton', () => {
  beforeEach(() => {
    resetApp()
    client.store.set({ online: true, base: 'http://pc', token: 'tk' })
    reply = { signals: { changed: 3, ahead: 1, behind: 2 } }
    request = vi.spyOn(client, 'request').mockImplementation((async () => {
      if (reply instanceof Error) throw reply
      return reply
    }) as never)
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('mostra ●3 ↑1 ↓2 com o aria-label curto e pede só o projeto da conversa', async () => {
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(request).toHaveBeenCalledWith(`/api/git-signals?cwd=${encodeURIComponent(CWD)}`)
    const btn = screen.getByRole('button', { name: '3 alterados, 1 para enviar, 2 para baixar' })
    expect(btn.textContent).toBe('312')
    expect(btn.getAttribute('title')).toBeNull()
  })

  it('sinal zerado some; tudo zerado, o botão some', async () => {
    reply = { signals: { changed: 0, ahead: 0, behind: 4 } }
    const { rerender } = render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(screen.getByRole('button', { name: '4 para baixar' }).textContent).toBe('4')
    reply = { signals: { changed: 0, ahead: 0, behind: 0 } }
    rerender(<GitSignalsButton cwd={CWD} busy={true} />) // começo do turno relê
    await flush()
    expect(signalsButton()).toBeNull()
  })

  it('projeto sem leitura, que não é git ou do outro PC (403): nada', async () => {
    reply = { signals: null }
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(signalsButton()).toBeNull()
    cleanup()
    reply = new HttpError(403, { error: 'projeto desconhecido' })
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(signalsButton()).toBeNull()
  })

  it('Sandbox: não pergunta ao PC e não mostra nada', async () => {
    render(<GitSignalsButton cwd="/home/u/.agent/sandbox/2026-12-04_08-52_ab12" busy={false} />)
    await flush()
    expect(request).not.toHaveBeenCalled()
    expect(signalsButton()).toBeNull()
  })

  it('sem conexão some na hora (sem número velho) e relê ao reconectar', async () => {
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(signalsButton()).not.toBeNull()
    act(() => client.store.set({ online: false }))
    expect(signalsButton()).toBeNull()
    reply = { signals: { changed: 1, ahead: 0, behind: 0 } }
    act(() => client.store.set({ online: true }))
    await flush()
    expect(screen.getByRole('button', { name: '1 alterado' })).toBeTruthy()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('relê no fim do turno e a cada 30 s com a conversa aberta', async () => {
    vi.useFakeTimers()
    const { rerender } = render(<GitSignalsButton cwd={CWD} busy={true} />)
    await flush()
    rerender(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    expect(request).toHaveBeenCalledTimes(2)
    await act(async () => void vi.advanceTimersByTime(GIT_SIGNALS_REFRESH_MS))
    expect(request).toHaveBeenCalledTimes(3)
    cleanup()
    await act(async () => void vi.advanceTimersByTime(GIT_SIGNALS_REFRESH_MS * 3))
    expect(request).toHaveBeenCalledTimes(3)
  })

  it('tocar abre a folha: título, três textos, aviso do PC e Fechar focado; Escape fecha', async () => {
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    fireEvent.click(signalsButton()!)
    const dialog = screen.getByRole('dialog', { name: 'Situação no GitHub' })
    expect(dialog.querySelector('h3')?.textContent).toBe('agent-code no GitHub')
    expect([...dialog.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '3arquivos alterados ainda não salvos (sem commit)',
      '1salvamento ainda não enviado (push pendente)',
      '2atualizações no GitHub para baixar (pull)'
    ])
    expect(dialog.textContent).toContain('Para salvar, enviar ou baixar, use o Agent Code no computador.')
    const fechar = screen.getByRole('button', { name: 'Fechar' })
    expect(document.activeElement).toBe(fechar)
    expect(signalsButton()!.className).toContain('pressed')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(signalsButton())
  })

  it('fecha pelo Fechar, por toque fora e pelo voltar do Android; toque dentro não fecha', async () => {
    render(<GitSignalsButton cwd={CWD} busy={false} />)
    await flush()
    fireEvent.click(signalsButton()!)
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(signalsButton()!)
    fireEvent.click(document.querySelector('.modal-overlay')!)
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(signalsButton()!)
    act(() => void handleBack())
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
