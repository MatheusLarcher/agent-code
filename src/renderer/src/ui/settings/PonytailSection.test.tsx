// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_CONFIG, type AppConfig } from '@shared/ipc'
import { PonytailSection } from './PonytailSection'

afterEach(() => {
  cleanup()
  delete (window as unknown as { api?: unknown }).api
})

function montar(ponytailLigado: boolean | undefined, instalar: () => Promise<{ ok: boolean }> = async () => ({ ok: true })) {
  const ponytailInstalar = vi.fn(instalar)
  ;(window as unknown as { api: unknown }).api = { ponytailInstalar }
  const setCfg = vi.fn()
  const patchConfig = vi.fn(async () => undefined)
  const cfg = { ...DEFAULT_CONFIG, ponytailLigado } as unknown as AppConfig
  render(<PonytailSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />)
  const caixa = screen.getByRole('checkbox', { name: /Usar o Ponytail/ }) as HTMLInputElement
  return { caixa, ponytailInstalar, setCfg, patchConfig }
}

describe('PonytailSection — ligar e desligar o Ponytail', () => {
  it('vem ligado quando a config não diz nada (config antiga) e desligado só se for false', () => {
    expect(montar(undefined).caixa.checked).toBe(true)
    cleanup()
    expect(montar(true).caixa.checked).toBe(true)
    cleanup()
    expect(montar(false).caixa.checked).toBe(false)
  })

  it('desligar grava a escolha e não baixa nada', async () => {
    const { caixa, patchConfig, ponytailInstalar } = montar(true)
    fireEvent.click(caixa)
    await waitFor(() => expect(patchConfig).toHaveBeenCalledWith({ ponytailLigado: false }))
    expect(ponytailInstalar).not.toHaveBeenCalled()
  })

  it('ligar grava a escolha e pede a instalação, mostrando que está baixando', async () => {
    let terminar: (v: { ok: boolean }) => void = () => undefined
    const { caixa, patchConfig, ponytailInstalar } = montar(false, () => new Promise((ok) => (terminar = ok)))
    fireEvent.click(caixa)
    await waitFor(() => expect(patchConfig).toHaveBeenCalledWith({ ponytailLigado: true }))
    expect(await screen.findByText('Baixando o Ponytail…')).toBeTruthy()
    expect(ponytailInstalar).toHaveBeenCalledTimes(1)
    expect(caixa.disabled).toBe(true) // sem religar/desligar no meio do download
    terminar({ ok: true })
    await waitFor(() => expect(screen.queryByText('Baixando o Ponytail…')).toBeNull())
    expect(caixa.disabled).toBe(false)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('sem internet: fica ligado e avisa que não baixou agora', async () => {
    const { caixa } = montar(false, async () => ({ ok: false }))
    fireEvent.click(caixa)
    const aviso = await screen.findByText(/não baixou agora/)
    expect(aviso.closest('[role="status"]')).not.toBeNull()
  })

  it('se a gravação falhar, volta o botão para onde estava e não deixa erro solto', async () => {
    const { caixa, setCfg, patchConfig, ponytailInstalar } = montar(true)
    patchConfig.mockRejectedValueOnce(new Error('disco cheio'))
    fireEvent.click(caixa)
    await waitFor(() => expect(setCfg).toHaveBeenCalledTimes(2)) // otimista e volta
    expect(ponytailInstalar).not.toHaveBeenCalled()
  })
})
