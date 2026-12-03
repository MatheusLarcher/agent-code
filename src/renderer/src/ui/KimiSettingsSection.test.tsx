import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { DEFAULT_CONFIG, type AppConfig, type KimiConnectionResult } from '@shared/ipc'
import { KimiSettingsSection } from './KimiSettingsSection'

afterEach(cleanup)

let latest: AppConfig = DEFAULT_CONFIG
const patchConfig = vi.fn(async () => {})

function Harness({ test, initial }: { test: (k: string) => Promise<KimiConnectionResult>; initial?: Partial<AppConfig['kimi']> }) {
  const [cfg, setCfg] = useState<AppConfig>({ ...DEFAULT_CONFIG, kimi: { ...DEFAULT_CONFIG.kimi, ...initial } })
  latest = cfg
  return <KimiSettingsSection cfg={cfg} setCfg={(u) => setCfg((c) => u(c))} patchConfig={patchConfig} loaded testConnection={test} />
}

describe('KimiSettingsSection', () => {
  afterEach(() => patchConfig.mockClear())

  it('testar conexão grava região, janela e modelos e liga o Kimi, sem regravar a chave que não mudou', async () => {
    const test = vi.fn(async () => ({ ok: true, message: 'Conectado: K3.1 Pro, janela de 256K.', region: 'intl' as const, contextWindow: 262_144, models: ['k3.1-pro'] }))
    render(<Harness test={test} initial={{ apiKey: 'sk-kimi-a' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Testar conexão' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Conectado'))
    expect(screen.getByRole('status').textContent).not.toContain('Salvar')
    expect(test).toHaveBeenCalledWith('sk-kimi-a')
    const plano = { enabled: true, region: 'intl', contextWindow: 262_144, models: ['k3.1-pro'] }
    expect(latest.kimi).toMatchObject(plano)
    expect(patchConfig).toHaveBeenCalledTimes(1)
    expect(patchConfig).toHaveBeenCalledWith({ kimi: plano })
  })

  it('erro do teste aparece e não liga o Kimi', async () => {
    const test = vi.fn(async () => ({ ok: false, message: 'Chave do Kimi inválida ou expirada.' }))
    render(<Harness test={test} initial={{ apiKey: 'sk-kimi-ruim' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Testar conexão' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('inválida'))
    expect(latest.kimi.enabled).toBe(false)
    expect(latest.kimi.models).toEqual([])
    expect(patchConfig).not.toHaveBeenCalled()
  })

  it('sem chave o botão fica desabilitado; a chave nova grava ao sair do campo e zera o plano testado', async () => {
    render(<Harness test={vi.fn()} initial={{ apiKey: '', models: [] }} />)
    expect((screen.getByRole('button', { name: 'Testar conexão' }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    render(<Harness test={vi.fn()} initial={{ apiKey: 'sk-kimi-a', models: ['k3.1-pro'] }} />)
    const campo = screen.getByLabelText('Chave do Kimi Code')
    fireEvent.change(campo, { target: { value: ' sk-kimi-b ' } })
    // Digitar não grava: cada gravação de chave passa por cifra + banco.
    expect(patchConfig).not.toHaveBeenCalled()
    fireEvent.blur(campo)
    expect(patchConfig).toHaveBeenCalledWith({ kimi: { apiKey: 'sk-kimi-b', models: [] } })
    expect(latest.kimi).toMatchObject({ apiKey: 'sk-kimi-b', models: [] })
    expect(await screen.findByText('Salvo')).toBeTruthy()
    // Sair de novo sem mudar não regrava o segredo.
    fireEvent.blur(campo)
    expect(patchConfig).toHaveBeenCalledTimes(1)
  })

  it('o interruptor grava só {kimi:{enabled}}; Enter no campo da chave também grava', () => {
    render(<Harness test={vi.fn()} initial={{ apiKey: 'sk-kimi-a' }} />)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(patchConfig).toHaveBeenLastCalledWith({ kimi: { enabled: true } })
    const campo = screen.getByLabelText('Chave do Kimi Code')
    fireEvent.change(campo, { target: { value: 'sk-kimi-c' } })
    fireEvent.keyDown(campo, { key: 'Enter' })
    expect(patchConfig).toHaveBeenLastCalledWith({ kimi: { apiKey: 'sk-kimi-c', models: [] } })
  })

  it('instruções da organização gravam ao sair do campo', () => {
    render(<Harness test={vi.fn()} />)
    const campo = screen.getByLabelText('Instruções da organização para modelos não Claude')
    fireEvent.change(campo, { target: { value: 'Responda em português.' } })
    expect(patchConfig).not.toHaveBeenCalled()
    fireEvent.blur(campo)
    expect(patchConfig).toHaveBeenCalledWith({ externalOrgInstructions: 'Responda em português.' })
    expect(latest.externalOrgInstructions).toBe('Responda em português.')
  })
})
