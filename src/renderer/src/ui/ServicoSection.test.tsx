// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ServicoEstado, ServicoResultado } from '@shared/servico'
import { ServicoSection } from './ServicoSection'
import { ServicoSairModal } from './ServicoSairModal'
import { UiProvider } from './UiProvider'

function instalarApi(estado: ServicoEstado, extra: Record<string, unknown> = {}) {
  let sairPedido: (() => void) | null = null
  const api = {
    getServico: vi.fn(async () => estado),
    ligarServico: vi.fn(async (): Promise<ServicoResultado> => ({ ok: true, mensagem: 'Modo serviço ligado.', estado: { situacao: 'ligado' } })),
    desligarServico: vi.fn(async (): Promise<ServicoResultado> => ({ ok: true, mensagem: 'Modo serviço desligado.', estado: { situacao: 'desligado' } })),
    sairDoApp: vi.fn(async (): Promise<ServicoResultado | null> => null),
    onServicoMudou: vi.fn(() => () => {}),
    onServicoSairPedido: vi.fn((cb: () => void) => {
      sairPedido = cb
      return () => {}
    }),
    ...extra
  }
  ;(window as unknown as { api: unknown }).api = api
  return { api, pedirSair: () => act(() => sairPedido?.()) }
}

const montar = async (ui: JSX.Element): Promise<void> => {
  await act(async () => {
    render(<UiProvider>{ui}</UiProvider>)
  })
}
const interruptor = (): HTMLInputElement => screen.getByText('Modo serviço').closest('label')!.querySelector('input')!

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { api?: unknown }).api
})

describe('Configurações › Modo serviço', () => {
  it('nasce desligado; ligar pede a senha antes de qualquer coisa', async () => {
    const { api } = instalarApi({ situacao: 'desligado' })
    await montar(<ServicoSection />)
    expect(interruptor().checked).toBe(false)
    expect(screen.queryByLabelText('Senha da sua conta do Windows')).toBeNull()
    fireEvent.click(interruptor())
    const campo = screen.getByLabelText('Senha da sua conta do Windows') as HTMLInputElement
    expect(campo.type).toBe('password')
    expect(screen.getByText(/entra sozinho na sua conta e bloqueia a tela/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Ligar o modo serviço' }) as HTMLButtonElement).disabled).toBe(true)
    expect(api.ligarServico).not.toHaveBeenCalled()
  })

  it('envia a senha digitada, limpa o campo e mostra ligado', async () => {
    const { api } = instalarApi({ situacao: 'desligado' })
    await montar(<ServicoSection />)
    fireEvent.click(interruptor())
    const campo = screen.getByLabelText('Senha da sua conta do Windows') as HTMLInputElement
    fireEvent.change(campo, { target: { value: 'minha senha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar a senha' }))
    expect(campo.type).toBe('text')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ligar o modo serviço' }))
    })
    expect(api.ligarServico).toHaveBeenCalledWith('minha senha')
    await waitFor(() => expect(screen.getByText(/O vigia abre o app/)).toBeTruthy())
    expect(screen.queryByLabelText('Senha da sua conta do Windows')).toBeNull()
    expect(interruptor().checked).toBe(true)
  })

  it('senha errada: avisa, o campo fica vazio para tentar de novo', async () => {
    instalarApi(
      { situacao: 'desligado' },
      { ligarServico: vi.fn(async () => ({ ok: false, mensagem: 'Senha incorreta.', estado: { situacao: 'desligado' } })) }
    )
    await montar(<ServicoSection />)
    fireEvent.click(interruptor())
    const campo = screen.getByLabelText('Senha da sua conta do Windows') as HTMLInputElement
    fireEvent.change(campo, { target: { value: 'errada' } })
    await act(async () => {
      fireEvent.submit(campo.closest('form')!)
    })
    await waitFor(() => expect(screen.getByText('Senha incorreta.')).toBeTruthy())
    expect((screen.getByLabelText('Senha da sua conta do Windows') as HTMLInputElement).value).toBe('')
  })

  it('ligado: desligar não pede senha', async () => {
    const { api } = instalarApi({ situacao: 'ligado' })
    await montar(<ServicoSection />)
    await waitFor(() => expect(interruptor().checked).toBe(true))
    await act(async () => {
      fireEvent.click(interruptor())
    })
    expect(api.desligarServico).toHaveBeenCalledOnce()
    await waitFor(() => expect(interruptor().checked).toBe(false))
  })

  it('quebrado: mostra o motivo; indisponível: interruptor travado com o porquê', async () => {
    instalarApi({ situacao: 'quebrado', motivo: 'O vigia está instalado, mas parado.' })
    await montar(<ServicoSection />)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/parado/))
    cleanup()
    instalarApi({ situacao: 'indisponivel', motivo: 'Neste sistema ainda não está disponível.' })
    await montar(<ServicoSection />)
    await waitFor(() => expect(interruptor().disabled).toBe(true))
    expect(screen.getByText('Neste sistema ainda não está disponível.')).toBeTruthy()
  })
})

describe('Sair com o modo serviço ligado', () => {
  it('o "Sair…" da bandeja abre o aviso; Cancelar fecha sem sair', async () => {
    const { api, pedirSair } = instalarApi({ situacao: 'ligado' })
    await montar(<ServicoSairModal />)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    pedirSair()
    expect(screen.getByRole('alertdialog').textContent).toMatch(/o vigia abre o app de novo/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.sairDoApp).not.toHaveBeenCalled()
  })

  it('"Desligar o modo e fechar" e "Fechar assim mesmo" mandam o pedido certo', async () => {
    const { api, pedirSair } = instalarApi({ situacao: 'ligado' })
    await montar(<ServicoSairModal />)
    pedirSair()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desligar o modo e fechar' }))
    })
    expect(api.sairDoApp).toHaveBeenLastCalledWith(true)
    cleanup()
    const outro = instalarApi({ situacao: 'ligado' })
    await montar(<ServicoSairModal />)
    outro.pedirSair()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fechar assim mesmo' }))
    })
    expect(outro.api.sairDoApp).toHaveBeenLastCalledWith(false)
  })

  it('desligar falhou: o app fica aberto e o motivo aparece', async () => {
    const { pedirSair } = instalarApi(
      { situacao: 'ligado' },
      { sairDoApp: vi.fn(async () => ({ ok: false, mensagem: 'O vigia não respondeu.', estado: { situacao: 'quebrado' } })) }
    )
    await montar(<ServicoSairModal />)
    pedirSair()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desligar o modo e fechar' }))
    })
    await waitFor(() => expect(screen.getByText('O vigia não respondeu.')).toBeTruthy())
    expect((screen.getByRole('button', { name: 'Desligar o modo e fechar' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('Modo serviço no Linux', () => {
  it('ligar não pede a senha da conta: mostra os dois avisos e liga com uma confirmação', async () => {
    const { api } = instalarApi({ situacao: 'desligado', sistema: 'linux' })
    await montar(<ServicoSection />)
    fireEvent.click(interruptor())
    expect(screen.queryByLabelText('Senha da sua conta do Windows')).toBeNull()
    expect(screen.getByText(/de 1 a 3 segundos/)).toBeTruthy()
    expect(screen.getByText(/fora do chaveiro do sistema/)).toBeTruthy()
    expect(screen.getByText(/pedir a senha de administrador uma vez/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Ligar o modo serviço' }))
    })
    expect(api.ligarServico).toHaveBeenCalledWith('')
  })

  it('o aviso de depois do reinício aparece nas Configurações e como toast uma vez só', async () => {
    const aviso = 'Neste reinício o Linux não entrou sozinho na sua conta.'
    instalarApi({ situacao: 'ligado', sistema: 'linux', aviso })
    await montar(
      <>
        <ServicoSection />
        <ServicoSairModal />
      </>
    )
    await waitFor(() => expect(screen.getAllByText(aviso).length).toBe(2))
  })
})
