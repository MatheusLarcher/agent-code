import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { ClaudeAccountView, ReloginResult } from '@shared/claudeAccounts'
import { loginEnding } from './accountUsageView'
import { LoginEndingNotice } from './LoginEndingNotice'
import { reloginWithNotice } from './reloginWithNotice'

const HOUR = 3_600_000
const NOW = new Date(2026, 11, 22, 12, 0).getTime()
const account = (over: Partial<ClaudeAccountView> = {}): ClaudeAccountView => ({
  id: 'b', label: 'Trabalho', email: 'b@exemplo.com', plan: 'max', rateLimitTier: null, status: 'connected',
  isDefault: false, enabled: true, sameLoginAs: null, usage: null, loginEndsAt: NOW + 48 * HOUR, ...over
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('quando o login vence', () => {
  it('fala hoje, amanhã ou em N dias, e só dentro de 3 dias', () => {
    expect(loginEnding(account({ loginEndsAt: NOW + 6 * HOUR }), NOW)).toBe('vence hoje às 18:00')
    expect(loginEnding(account({ loginEndsAt: NOW + 13 * HOUR }), NOW)).toBe('vence amanhã às 01:00')
    expect(loginEnding(account({ loginEndsAt: NOW + 72 * HOUR }), NOW)).toBe('vence em 3 dias')
    expect(loginEnding(account({ loginEndsAt: NOW + 73 * HOUR }), NOW)).toBeNull()
  })

  it('não avisa sem data, vencido, desconectado, desmarcado ou repetido', () => {
    for (const over of [{ loginEndsAt: null }, { loginEndsAt: NOW - 1 }, { status: 'expired' as const }, { enabled: false }, { sameLoginAs: 'X' }]) {
      expect(loginEnding(account(over), NOW)).toBeNull()
    }
  })
})

describe('aviso de login perto de vencer', () => {
  it('"Renovar agora" abre o login da conta e o aviso some até terminar', async () => {
    let finish = (): void => undefined
    const onRenew = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
    const view = render(<LoginEndingNotice accounts={[account(), account({ id: 'c', label: 'Longe', loginEndsAt: NOW + 480 * HOUR })]} onRenew={onRenew} />)
    expect(view.getByText('O login da conta Trabalho vence em 2 dias')).toBeTruthy()
    expect(view.queryByText(/Longe/)).toBeNull()
    fireEvent.click(view.getByText('Renovar agora'))
    expect(onRenew).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
    expect(view.queryByRole('status')).toBeNull()
    await act(async () => finish())
    expect(view.getByRole('status')).toBeTruthy() // não renovou: o aviso volta
    view.rerender(<LoginEndingNotice accounts={[account({ loginEndsAt: NOW + 720 * HOUR })]} onRenew={onRenew} />)
    expect(view.queryByRole('status')).toBeNull()
  })

  it('aparece sozinho com o app aberto; "Lembrar amanhã" cala por 24 h', () => {
    const view = render(<LoginEndingNotice accounts={[account({ loginEndsAt: NOW + 73 * HOUR })]} onRenew={async () => undefined} />)
    expect(view.queryByRole('status')).toBeNull()
    act(() => void vi.advanceTimersByTime(1.5 * HOUR))
    fireEvent.click(view.getByText('Lembrar amanhã'))
    expect(view.queryByRole('status')).toBeNull()
    act(() => void vi.advanceTimersByTime(23 * HOUR))
    expect(view.queryByRole('status')).toBeNull()
    act(() => void vi.advanceTimersByTime(1.5 * HOUR))
    expect(view.getByRole('status')).toBeTruthy()
  })
})

it('entrou com a conta errada: diz qual entrou, qual era e que nada mudou', async () => {
  const result: ReloginResult = { ok: false, reason: 'wrong-account', expected: 'b@exemplo.com', got: 'x@exemplo.com' }
  Object.assign(window, { api: { claudeAccountsRelogin: vi.fn(async () => result) } })
  const notify = vi.fn()
  await reloginWithNotice(notify, 'b', 'b@exemplo.com')
  expect(notify).toHaveBeenLastCalledWith('erro', expect.stringMatching(/x@exemplo\.com.*b@exemplo\.com.*Nada mudou/))
})
