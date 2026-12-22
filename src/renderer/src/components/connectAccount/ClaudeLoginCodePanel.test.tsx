// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeLoginState } from '@shared/claudeLogin'
import { ClaudeLoginCodePanel } from './ClaudeLoginCodePanel'

let push: (s: ClaudeLoginState) => void
let api: Record<string, ReturnType<typeof vi.fn>>
beforeEach(() => {
  api = {
    onAuthLoginState: vi.fn((cb: (s: ClaudeLoginState) => void) => { push = cb; return () => undefined }),
    authLoginStateNow: vi.fn(async () => ({ active: false })),
    authLoginCode: vi.fn(async () => ({ ok: true })),
    authLoginCancel: vi.fn(async () => ({ ok: true }))
  }
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(cleanup)

const mount = async (): Promise<void> => { await act(async () => { render(<ClaudeLoginCodePanel />) }) }

describe('ClaudeLoginCodePanel', () => {
  it('só aparece com login do Claude em andamento e some quando o navegador volta sozinho', async () => {
    await mount()
    expect(screen.queryByText('Entrar no Claude')).toBeNull()
    act(() => push({ active: true }))
    expect(screen.getByLabelText('Código de autenticação')).toBeTruthy()
    act(() => push({ active: false }))
    expect(screen.queryByText('Entrar no Claude')).toBeNull()
  })

  it('oferece o link reserva quando o navegador não abriu', async () => {
    await mount()
    act(() => push({ active: true }))
    expect(screen.queryByRole('link')).toBeNull()
    act(() => push({ active: true, url: 'https://claude.ai/oauth/authorize?x' }))
    expect(screen.getByRole('link', { name: 'Abrir a página de login' }).getAttribute('href')).toBe('https://claude.ai/oauth/authorize?x')
  })

  it('aparece se o login já estava em andamento ao montar', async () => {
    api.authLoginStateNow.mockResolvedValue({ active: true })
    await mount()
    expect(screen.getByText('Entrar no Claude')).toBeTruthy()
  })

  it('colar e Entrar manda o código ao login em andamento', async () => {
    await mount()
    act(() => push({ active: true }))
    fireEvent.change(screen.getByLabelText('Código de autenticação'), { target: { value: 'abc#def' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })))
    expect(api.authLoginCode).toHaveBeenCalledWith('abc#def')
    expect(screen.getByRole('button', { name: 'Conferindo…' })).toBeTruthy()
  })

  it('código incompleto fica no painel com o porquê', async () => {
    api.authLoginCode.mockResolvedValue({ ok: false, reason: 'invalid' })
    await mount()
    act(() => push({ active: true }))
    fireEvent.change(screen.getByLabelText('Código de autenticação'), { target: { value: 'abc' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' })))
    expect(screen.getByRole('alert').textContent).toMatch(/não parece o código completo/)
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy()
  })

  it('código recusado pelo Claude explica e oferece fechar; cancelar encerra o login', async () => {
    await mount()
    act(() => push({ active: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar login' }))
    expect(api.authLoginCancel).toHaveBeenCalled()
    act(() => push({ active: false, codeRejected: true }))
    expect(screen.getByRole('alert').textContent).toMatch(/não foi aceito/)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByText('Entrar no Claude')).toBeNull()
  })
})
