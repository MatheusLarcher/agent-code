// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_CONFIG, type AppConfig } from '@shared/ipc'
import type { LinuxSistemaEstado, ResultadoAdminSemSenha } from '@shared/linuxSistema'
import { capacidadesDoSistema } from '@shared/platform'
import { AdminLinuxSection } from './AdminLinuxSection'
import { AvisoControle } from '../components/AvisoControle'
import { SettingsModal } from './SettingsModal'
import { UiProvider } from './UiProvider'

/** A `window.api` mínima de um app no sistema pedido, com a parte Linux falsa. */
function installApi(platform: string, estado: LinuxSistemaEstado, definir?: (ligar: boolean) => Promise<ResultadoAdminSemSenha>) {
  const api = {
    plataforma: capacidadesDoSistema(platform),
    getConfig: vi.fn(async (): Promise<AppConfig> => ({ ...DEFAULT_CONFIG })),
    setConfig: vi.fn(async () => {}),
    getCacheInfo: vi.fn(async () => ({ dir: '/home/u/dados', dbPath: '/home/u/dados/app.db' })),
    getAppVersion: vi.fn(async () => '0.0.0'),
    getUpdateState: vi.fn(async () => ({ phase: 'ocioso', version: null, percent: null, checkedAt: null, error: null, canInstallNow: false, blockedBy: null })),
    onUpdateStateChanged: vi.fn(() => () => {}),
    getChromeBridgeStatus: vi.fn(async () => ({ listening: false, port: null, connected: false, extensionVersion: null, userAgent: null })),
    onChromeControlChanged: vi.fn(() => () => {}),
    onChromeBridgeStatusChanged: vi.fn(() => () => {}),
    codexStatus: vi.fn(async () => ({ connected: false })),
    getLinuxSistema: vi.fn(async () => estado),
    definirAdminSemSenha: vi.fn(definir ?? (async (ligar: boolean) => ({ ok: true, estado: ligar ? 'ligado' : 'desligado', mensagem: ligar ? 'Acesso de administrador ligado.' : 'Acesso de administrador desligado.' }) as ResultadoAdminSemSenha)),
    onLinuxSistemaMudou: vi.fn(() => () => {})
  }
  ;(window as unknown as { api: unknown }).api = api
  return api
}

const secao = async (): Promise<void> => {
  await act(async () => {
    render(<UiProvider><AdminLinuxSection /></UiProvider>)
  })
}
const interruptor = (): HTMLInputElement => screen.getByText('Acesso de Administrador').closest('label')!.querySelector('input')!

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { api?: unknown }).api
})

describe('Configurações por sistema', () => {
  const modal = async (): Promise<void> => {
    await act(async () => {
      render(
        <UiProvider>
          <SettingsModal onClose={() => undefined} skipPerms={false} onToggleSkipPerms={() => undefined} windowsControlEnabled={false} onToggleWindowsControl={() => undefined} />
        </UiProvider>
      )
    })
    await waitFor(() => expect(screen.getByText(/Permitir tudo/)).toBeTruthy())
  }

  it('Windows: "Permitir controle do Windows" aparece; o acesso de administrador do Linux não', async () => {
    installApi('win32', { adminSemSenha: 'indisponivel', chaveiroSemCifra: false })
    await modal()
    expect(screen.queryByText(/Permitir controle do Windows/)).not.toBeNull()
    expect(screen.queryByText('Acesso de Administrador')).toBeNull()
  })

  it('Linux: sem o controle do Windows; com o acesso de administrador', async () => {
    installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: false })
    await modal()
    expect(screen.queryByText(/Permitir controle do Windows/)).toBeNull()
    await waitFor(() => expect(screen.queryByText('Acesso de Administrador')).not.toBeNull())
  })

  it('Mac: nem um nem outro', async () => {
    installApi('darwin', { adminSemSenha: 'indisponivel', chaveiroSemCifra: false })
    await modal()
    expect(screen.queryByText(/Permitir controle do Windows/)).toBeNull()
    expect(screen.queryByText('Acesso de Administrador')).toBeNull()
  })
})

describe('Acesso de Administrador (Linux)', () => {
  it('nasce desligado, lê o estado REAL ao abrir e liga com toast de sucesso e aviso fixo', async () => {
    const api = installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: false })
    await secao()
    expect(api.getLinuxSistema).toHaveBeenCalledWith(true)
    await waitFor(() => expect(interruptor().disabled).toBe(false))
    expect(interruptor().checked).toBe(false)
    expect(screen.queryByText(/qualquer programa aberto na sua conta/)).toBeNull()
    await act(async () => { fireEvent.click(interruptor()) })
    expect(api.definirAdminSemSenha).toHaveBeenCalledWith(true)
    await waitFor(() => expect(interruptor().checked).toBe(true))
    expect(screen.getByText(/qualquer programa aberto na sua conta/)).toBeTruthy()
    expect(await screen.findByText('Acesso de administrador ligado.')).toBeTruthy()
  })

  it('o estado vem do sistema: regra apagada por fora aparece desligada mesmo depois de ter sido ligada', async () => {
    installApi('linux', { adminSemSenha: 'ligado', chaveiroSemCifra: false })
    await secao()
    await waitFor(() => expect(interruptor().checked).toBe(true))
    cleanup()
    installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: false })
    await secao()
    await waitFor(() => expect(interruptor().disabled).toBe(false))
    expect(interruptor().checked).toBe(false)
  })

  it('senha cancelada não é erro: volta ao estado anterior com aviso curto', async () => {
    installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: false }, async () => ({ ok: false, cancelado: true, estado: 'desligado', mensagem: 'Senha cancelada. Nada mudou.' }))
    await secao()
    await waitFor(() => expect(interruptor().disabled).toBe(false))
    await act(async () => { fireEvent.click(interruptor()) })
    await waitFor(() => expect(interruptor().checked).toBe(false))
    expect(await screen.findByText('Senha cancelada. Nada mudou.')).toBeTruthy()
  })

  it('sem o ajudante instalado: interruptor travado e diz o que fazer', async () => {
    installApi('linux', { adminSemSenha: 'indisponivel', chaveiroSemCifra: false })
    await secao()
    await waitFor(() => expect(screen.getByText(/falta o ajudante de administrador/)).toBeTruthy())
    expect(interruptor().disabled).toBe(true)
  })

  it('chaveiro sem cifra: avisa que as contas não serão lembradas e por quê', async () => {
    installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: true })
    await secao()
    expect(await screen.findByText(/contas Claude não serão lembradas/)).toBeTruthy()
    expect(screen.getByText(/sem um cofre de senhas/)).toBeTruthy()
  })

  it('sem jargão na tela: nada de polkit nem root', async () => {
    installApi('linux', { adminSemSenha: 'ligado', chaveiroSemCifra: true })
    await secao()
    await waitFor(() => expect(interruptor().checked).toBe(true))
    expect(document.body.textContent).not.toMatch(/polkit|\broot\b|pkexec|sudo/i)
  })
})

describe('Aviso "!" do chat', () => {
  it('Linux com o acesso ligado: aviso à vista; desligado ou Windows: nada', async () => {
    installApi('linux', { adminSemSenha: 'ligado', chaveiroSemCifra: false })
    await act(async () => { render(<AvisoControle windows={false} pulso={0} />) })
    expect(await screen.findByText('Acesso de administrador ligado')).toBeTruthy()
    cleanup()
    installApi('linux', { adminSemSenha: 'desligado', chaveiroSemCifra: false })
    await act(async () => { render(<AvisoControle windows={false} pulso={0} />) })
    expect(screen.queryByText('Acesso de administrador ligado')).toBeNull()
    cleanup()
    const api = installApi('win32', { adminSemSenha: 'ligado', chaveiroSemCifra: false })
    await act(async () => { render(<AvisoControle windows={false} pulso={0} />) })
    expect(screen.queryByText('Acesso de administrador ligado')).toBeNull()
    expect(api.getLinuxSistema).not.toHaveBeenCalled()
  })
})
