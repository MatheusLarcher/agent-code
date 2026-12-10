/** "Modo serviço" no celular: lê o estado pela ponte, acompanha o aviso do PC e desliga com confirmação. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Channels } from '@shared/ipc'
import type { ServicoEstado, ServicoResultado } from '@shared/servico'
import { client, toasts } from '../app/runtime'
import { resetApp } from '../app/testSupport'
import { ServicoCard } from './ServicoCard'

const flush = (): Promise<void> => act(async () => { await new Promise((r) => setTimeout(r, 0)) })

let estado: ServicoEstado
let desligar: ServicoResultado | Error
let calls: { channel: string; args: unknown[] }[]

function ponte(antigo = false): void {
  vi.spyOn(client, 'request').mockImplementation((async (path: string, opts?: { body?: { channel: string; args: unknown[] } }) => {
    if (path !== '/api/ipc' || !opts?.body) throw new Error('rota inesperada ' + path)
    calls.push(opts.body)
    if (antigo) return { ok: false, error: 'canal desconhecido' }
    if (opts.body.channel === Channels.servicoEstado) return { ok: true, result: estado }
    if (opts.body.channel === Channels.servicoDesligar) {
      if (desligar instanceof Error) return { ok: false, error: desligar.message }
      return { ok: true, result: desligar }
    }
    return { ok: false, error: 'inesperado' }
  }) as never)
}

const avisar = (payload: ServicoEstado): void => {
  act(() => {
    for (const tap of client.eventTaps) tap({ convId: 'office', event: { kind: 'app-ipc', channel: Channels.servicoMudou, payload } } as never)
  })
}

describe('ServicoCard', () => {
  beforeEach(() => {
    resetApp()
    calls = []
    estado = { situacao: 'ligado', sistema: 'windows' }
    desligar = { ok: true, mensagem: 'Modo serviço desligado.', estado: { situacao: 'desligado', sistema: 'windows' } }
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    client.eventTaps.clear()
  })

  it('ligado: mostra o estado (conferido agora) e o botão de desligar', async () => {
    ponte()
    render(<ServicoCard />)
    await flush()
    expect(calls[0]).toEqual({ channel: Channels.servicoEstado, args: [true] })
    expect(screen.getByText(/O Agent Code abre sozinho/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Desligar o modo serviço' })).toBeTruthy()
  })

  it('desliga só depois de confirmar e mostra o resultado como aviso', async () => {
    ponte()
    render(<ServicoCard />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Desligar o modo serviço' }))
    expect(calls.some((c) => c.channel === Channels.servicoDesligar)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Desligar agora' }))
    await flush()
    expect(calls.filter((c) => c.channel === Channels.servicoDesligar)).toHaveLength(1)
    expect(screen.getByText(/Desligado\. Para ligar/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Desligar/ })).toBeNull()
    expect(toasts.get().list.at(-1)).toMatchObject({ text: 'Modo serviço desligado.', tipo: 'sucesso' })
  })

  it('"Manter ligado" desiste sem chamar o PC', async () => {
    ponte()
    render(<ServicoCard />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Desligar o modo serviço' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manter ligado' }))
    expect(calls.some((c) => c.channel === Channels.servicoDesligar)).toBe(false)
    expect(screen.getByRole('button', { name: 'Desligar o modo serviço' })).toBeTruthy()
  })

  it('falha do PC vira aviso de erro e o card segue ligado', async () => {
    desligar = new Error('O vigia não respondeu')
    ponte()
    render(<ServicoCard />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Desligar o modo serviço' }))
    fireEvent.click(screen.getByRole('button', { name: 'Desligar agora' }))
    await flush()
    expect(toasts.get().list.at(-1)).toMatchObject({ tipo: 'erro' })
    expect(toasts.get().list.at(-1)?.text).toContain('O vigia não respondeu')
    expect(screen.getByRole('button', { name: 'Desligar o modo serviço' })).toBeTruthy()
  })

  it('acompanha o aviso do PC ao vivo (mudou de estado, aviso do reinício)', async () => {
    ponte()
    render(<ServicoCard />)
    await flush()
    avisar({ situacao: 'ligado', sistema: 'linux', aviso: 'Neste reinício o Linux não entrou sozinho na sua conta.' })
    expect(screen.getByText(/não entrou sozinho/)).toBeTruthy()
    avisar({ situacao: 'desligado', sistema: 'linux' })
    expect(screen.getByText(/Desligado\. Para ligar/)).toBeTruthy()
  })

  it('PC antigo (sem o canal) ou sem o modo: o card não aparece', async () => {
    ponte(true)
    const { container, unmount } = render(<ServicoCard />)
    await flush()
    expect(container.firstChild).toBeNull()
    unmount()
    vi.restoreAllMocks()
    estado = { situacao: 'indisponivel', motivo: 'x' }
    ponte()
    const r = render(<ServicoCard />)
    await flush()
    expect(r.container.firstChild).toBeNull()
  })
})
