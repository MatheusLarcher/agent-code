// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GithubLoginState, GithubStatus } from '@shared/github'
import { GithubDialog, GITHUB_CONSENT } from './GithubDialog'
import { GithubSection } from './GithubSection'
import { GitDialogsHost } from '../git/GitDialogsHost'
import { __resetGithubStore, closeGithubDialog, openGithubDialog, startGithubLogin } from './githubStore'

const configured: GithubStatus = { configured: true, connected: false, autoAvailable: false }
const code = (patch = {}): GithubLoginState => ({ phase: 'code', userCode: 'ABCD-EFGH', verificationUri: 'https://evil.example', expiresAt: Date.now() + 900000, auto: 'manual', ...patch })
let event: (state: GithubLoginState) => void
let api: Record<string, ReturnType<typeof vi.fn>>
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}
async function open(): Promise<void> {
  render(<GithubDialog />)
  act(openGithubDialog)
  await screen.findByText(GITHUB_CONSENT)
}
const clickStart = async (): Promise<void> => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Conectar GitHub' })))
}

beforeEach(() => {
  __resetGithubStore()
  api = {
    githubStatus: vi.fn(async () => configured),
    githubLoginState: vi.fn(async () => ({ phase: 'idle' })),
    githubLoginStart: vi.fn(async () => code()),
    githubLoginCancel: vi.fn(async () => undefined),
    githubDisconnect: vi.fn(async () => configured),
    onGithubLoginChanged: vi.fn((cb) => { event = cb; return vi.fn() })
  }
  ;(window as unknown as { api: unknown }).api = api
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => undefined) } })
})
afterEach(() => { cleanup(); __resetGithubStore(); vi.useRealTimers() })

describe('GitHub consent and device code', () => {
  it('host opens GitHub without an active Git dialog', async () => {
    render(<GitDialogsHost busyFor={() => false} allowLlm={() => false} convIdFor={() => undefined} onAskAgent={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    act(openGithubDialog)
    await screen.findByText(GITHUB_CONSENT)
    expect(screen.getByRole('dialog').getAttribute('aria-labelledby')).toBe('github-title')
  })

  it('focus starts in dialog, traps Tab, closes on Escape and restores trigger', async () => {
    render(<><button type="button" onClick={openGithubDialog}>Abrir conexão</button><GithubDialog /></>)
    const trigger = screen.getByRole('button', { name: 'Abrir conexão' })
    trigger.focus()
    fireEvent.click(trigger)
    await screen.findByText(GITHUB_CONSENT)
    expect(document.activeElement).toBe(screen.getByRole('dialog'))
    fireEvent.keyDown(window, { key: 'Tab' })
    const first = screen.getByRole('button', { name: 'Fechar' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Conectar GitHub' }))
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(document.activeElement).toBe(trigger)
  })

  it('opening does not authorize; shows consent, private projects and honest manual guidance', async () => {
    await open()
    expect(api.githubLoginStart).not.toHaveBeenCalled()
    expect(screen.getByText(/inclusive os privados/)).toBeTruthy()
    expect(screen.getByText(/O controle do Chrome não está disponível/)).toBeTruthy()
    await clickStart()
    expect(api.githubLoginStart).toHaveBeenCalledTimes(1)
    expect(screen.getByText('ABCD-EFGH')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Abrir o GitHub' })
    expect(link.getAttribute('href')).toBe('https://github.com/login/device')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(screen.queryByText(/Ver meus projetos/)).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copiar' })))
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ABCD-EFGH')
    expect(screen.getByRole('button', { name: 'Copiado' })).toBeTruthy()
  })

  it('missing Client ID never offers login', async () => {
    api.githubStatus.mockResolvedValue({ ...configured, configured: false })
    render(<GithubDialog />)
    act(openGithubDialog)
    await screen.findByText('Ainda não configurado')
    expect(screen.queryByRole('button', { name: 'Conectar GitHub' })).toBeNull()
    await act(startGithubLogin)
    expect(api.githubLoginStart).not.toHaveBeenCalled()
  })

  it('trying falls back to manual without promising automation', async () => {
    api.githubLoginStart.mockResolvedValue(code({ auto: 'trying' }))
    await open(); await clickStart()
    expect(screen.getByText('Tentando autorizar pelo seu Chrome…')).toBeTruthy()
    act(() => event(code({ fallback: 'name-mismatch' })))
    expect(screen.getByText(/Confira se é o Agent Code antes de autorizar/)).toBeTruthy()
    expect(screen.getByText(/Esperando você confirmar/)).toBeTruthy()
  })

  it('expired, denied and error have recovery actions', async () => {
    await open(); await clickStart()
    act(() => event({ phase: 'expired' }))
    expect(screen.getByText(/O código venceu/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Gerar novo código' })))
    expect(api.githubLoginStart).toHaveBeenCalledTimes(2)
    act(() => event({ phase: 'denied' }))
    expect(screen.getByText(/Você não autorizou/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' })))
    expect(api.githubLoginStart).toHaveBeenCalledTimes(3)
    act(() => event({ phase: 'error', message: 'O GitHub não respondeu.' }))
    expect(screen.getByRole('alert').textContent).toContain('O GitHub não respondeu.')
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy()
  })

  it('local expiry hides old code and can generate a replacement', async () => {
    api.githubLoginStart.mockResolvedValue(code({ expiresAt: Date.now() - 1000 }))
    await open(); await clickStart()
    expect(screen.queryByText('ABCD-EFGH')).toBeNull()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Gerar novo código' })))
    expect(api.githubLoginStart).toHaveBeenCalledTimes(2)
  })

  it('clipboard failure stays inline', async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error('blocked'))
    await open(); await clickStart()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copiar' })))
    expect(screen.getByRole('alert').textContent).toContain('copie manualmente')
  })
})

describe('asynchronous events and ownership', () => {
  it('reload preserves the persisted account when authorization state is idle', async () => {
    api.githubStatus.mockResolvedValue({ ...configured, connected: true, login: 'persisted' })
    render(<><GithubDialog /><GithubSection /></>)
    act(openGithubDialog)
    await screen.findAllByText('Conectado como persisted.')
    expect(screen.getAllByRole('button', { name: 'Desconectar' })).toHaveLength(2)
    expect(screen.queryByText(GITHUB_CONSENT)).toBeNull()
    act(() => event({ phase: 'idle' }))
    expect(screen.getAllByText('Conectado como persisted.')).toHaveLength(2)
  })

  it('disconnect failure is visible in dialog and settings without losing the account or retry', async () => {
    api.githubStatus.mockResolvedValue({ ...configured, connected: true, login: 'persisted' })
    api.githubDisconnect.mockImplementationOnce(async () => {
      event({ phase: 'error', message: 'Não foi possível apagar o acesso salvo. Tente desconectar novamente.' })
      return { ...configured, connected: true, login: 'persisted' }
    })
    render(<><GithubDialog /><GithubSection /></>)
    act(openGithubDialog)
    await screen.findAllByText('Conectado como persisted.')
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Desconectar' })[0]))
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(screen.getAllByRole('alert').every((node) => node.textContent?.includes('Não foi possível apagar'))).toBe(true)
    expect(screen.getAllByText('Conectado como persisted.')).toHaveLength(2)
    expect(screen.getAllByRole('button', { name: 'Desconectar' }).every((node) => !(node as HTMLButtonElement).disabled)).toBe(true)
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Desconectar' })[0]))
    expect(api.githubDisconnect).toHaveBeenCalledTimes(2)
    expect(screen.getByText(GITHUB_CONSENT)).toBeTruthy()
  })

  it('disconnect idle event needs authoritative response to clear the persisted account', async () => {
    api.githubStatus.mockResolvedValue({ ...configured, connected: true, login: 'persisted' })
    api.githubDisconnect.mockImplementationOnce(async () => { event({ phase: 'idle' }); return configured })
    render(<GithubDialog />)
    act(openGithubDialog)
    await screen.findByText('Conectado como persisted.')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Desconectar' })))
    expect(screen.getByText(GITHUB_CONSENT)).toBeTruthy()
  })

  it('newer event wins over start response and request blocks duplicate starts/close', async () => {
    const response = deferred<GithubLoginState>()
    api.githubLoginStart.mockReturnValue(response.promise)
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Conectar GitHub' }))
    await act(async () => { void startGithubLogin(); void closeGithubDialog() })
    expect(api.githubLoginStart).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: 'Fechar' }) as HTMLButtonElement).disabled).toBe(true)
    act(() => event({ phase: 'connected', login: 'matheus' }))
    await act(async () => response.resolve(code()))
    expect(screen.getByText('Conectado como matheus.')).toBeTruthy()
    expect(screen.queryByText('ABCD-EFGH')).toBeNull()
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Fechar' })[0]))
    expect(api.githubLoginCancel).not.toHaveBeenCalled()
  })

  it('newer event wins over initial status and login snapshots', async () => {
    const status = deferred<GithubStatus>()
    const login = deferred<GithubLoginState>()
    api.githubStatus.mockReturnValue(status.promise)
    api.githubLoginState.mockReturnValue(login.promise)
    render(<GithubDialog />)
    act(openGithubDialog)
    act(() => event({ phase: 'connected', login: 'newer' }))
    await act(async () => { status.resolve(configured); login.resolve({ phase: 'idle' }) })
    expect(screen.getByText('Conectado como newer.')).toBeTruthy()
  })

  it('closing cancels only the flow started by this UI', async () => {
    await open(); await clickStart()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })))
    expect(api.githubLoginCancel).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => event(code())) // another caller started a flow
    act(openGithubDialog)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })))
    expect(api.githubLoginCancel).toHaveBeenCalledTimes(1)
  })

  it('inspecting an already active flow does not cancel it on Escape', async () => {
    api.githubLoginState.mockResolvedValue(code())
    render(<GithubDialog />)
    act(openGithubDialog)
    await screen.findByText('ABCD-EFGH')
    await act(async () => fireEvent.keyDown(window, { key: 'Escape' }))
    expect(api.githubLoginStart).not.toHaveBeenCalled()
    expect(api.githubLoginCancel).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('cancel failure keeps dialog open and permits another attempt', async () => {
    api.githubLoginCancel.mockRejectedValueOnce(new Error('IPC'))
    await open(); await clickStart()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })))
    expect(screen.getByRole('alert').textContent).toContain('Não foi possível cancelar')
    expect(screen.getByRole('dialog')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('connected state offers disconnect and the fixed revocation link', async () => {
    await open(); await clickStart()
    act(() => event({ phase: 'connected', login: 'matheus' }))
    expect(screen.getByRole('link', { name: /revogue o acesso/ }).getAttribute('href')).toBe('https://github.com/settings/applications')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Desconectar' })))
    expect(api.githubDisconnect).toHaveBeenCalledTimes(1)
    expect(screen.getByText(GITHUB_CONSENT)).toBeTruthy()
  })

  it('disconnect event is not overwritten by an older response', async () => {
    const response = deferred<GithubStatus>()
    api.githubDisconnect.mockReturnValue(response.promise)
    await open(); await clickStart()
    act(() => event({ phase: 'connected', login: 'first' }))
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
    act(() => event({ phase: 'connected', login: 'new-account' }))
    await act(async () => response.resolve(configured))
    expect(screen.getByText('Conectado como new-account.')).toBeTruthy()
  })

  it('settings shares one subscription, opens consent, and never starts login itself', async () => {
    render(<><GithubSection /><GithubDialog /></>)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Conectar GitHub' }) as HTMLButtonElement).disabled).toBe(false))
    expect(api.onGithubLoginChanged).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Conectar GitHub' }))
    expect(screen.getByText(GITHUB_CONSENT)).toBeTruthy()
    expect(api.githubLoginStart).not.toHaveBeenCalled()
  })
})
