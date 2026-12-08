// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SUPORTE_LINK_CLIENTE, type SuporteAjustes, type SuporteAjustesPatch } from '@shared/suporteRemoto'
import { SuporteRemotoSection } from './SuporteRemotoSection'
import { UiProvider } from './UiProvider'

function instalarApi(inicial: SuporteAjustes): { salvar: ReturnType<typeof vi.fn>; atual: () => SuporteAjustes } {
  let ajustes = inicial
  const salvar = vi.fn(async (patch: SuporteAjustesPatch) => {
    ajustes = {
      ativado: patch.ativado ?? ajustes.ativado,
      tecnico: patch.tecnico?.trim() ?? ajustes.tecnico
    }
    return { ok: true, ajustes }
  })
  ;(window as unknown as { api: unknown }).api = {
    getSuporteAjustes: vi.fn(async () => ajustes),
    getSuporteStatus: vi.fn(async () => ({ estado: 'desligado', convId: null })),
    onSuporteAjustesMudou: vi.fn(() => () => undefined),
    onSuporteStatusMudou: vi.fn(() => () => undefined),
    salvarSuporteAjustes: salvar
  }
  return { salvar, atual: () => ajustes }
}

const mostrar = (): { container: HTMLElement } =>
  render(
    <UiProvider>
      <SuporteRemotoSection />
    </UiProvider>
  )
const interruptor = (): HTMLInputElement => screen.getByRole('checkbox') as HTMLInputElement

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SuporteRemotoSection', () => {
  it('o interruptor liga e desliga sem pedir chave nenhuma', async () => {
    const { salvar, atual } = instalarApi({ ativado: false, tecnico: '' })
    mostrar()
    await waitFor(() => expect(interruptor().disabled).toBe(false))
    expect(interruptor().checked).toBe(false)
    fireEvent.click(interruptor())
    await waitFor(() => expect(salvar).toHaveBeenCalledWith({ ativado: true }))
    expect(await screen.findByText('Suporte remoto ativado.')).toBeTruthy()
    await waitFor(() => expect(interruptor().checked).toBe(true))
    fireEvent.click(interruptor())
    await waitFor(() => expect(salvar).toHaveBeenLastCalledWith({ ativado: false }))
    await waitFor(() => expect(atual()).toEqual({ ativado: false, tecnico: '' }))
  })

  it('vem ligado quando a config diz ligado, e não há campo de chave na tela', async () => {
    instalarApi({ ativado: true, tecnico: 'Ana' })
    const { container } = mostrar()
    await waitFor(() => expect(interruptor().checked).toBe(true))
    expect(container.querySelector('input[type="password"]')).toBeNull()
    expect(container.textContent).not.toMatch(/chave/i)
    expect(screen.queryByRole('button', { name: /chave|Trocar|Apagar/ })).toBeNull()
  })

  it('o nome só salva quando muda; erro do main aparece em toast', async () => {
    const { salvar } = instalarApi({ ativado: false, tecnico: 'Ana' })
    mostrar()
    const nome = (await screen.findByLabelText('Seu Nome')) as HTMLInputElement
    await waitFor(() => expect(nome.value).toBe('Ana'))
    const botao = screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)
    fireEvent.change(nome, { target: { value: 'Ana Paula' } })
    expect(botao.disabled).toBe(false)
    salvar.mockResolvedValueOnce({ ok: false, mensagem: 'O nome tem no máximo 40 caracteres.' })
    fireEvent.click(botao)
    expect(await screen.findByText('O nome tem no máximo 40 caracteres.')).toBeTruthy()
    fireEvent.click(botao)
    await waitFor(() => expect(salvar).toHaveBeenLastCalledWith({ tecnico: 'Ana Paula' }))
    expect(await screen.findByText('Nome salvo.')).toBeTruthy()
  })

  it('o link do cliente é o curto e o botão copia', async () => {
    instalarApi({ ativado: true, tecnico: 'Ana' })
    const copiar = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copiar }, configurable: true })
    mostrar()
    expect(await screen.findByText(SUPORTE_LINK_CLIENTE)).toBeTruthy()
    const botao = screen.getByRole('button', { name: 'Copiar link' })
    // Dica própria do app, nunca o `title` nativo.
    expect(botao.getAttribute('data-tip')).toBe('Copiar link')
    expect(botao.getAttribute('title')).toBeNull()
    fireEvent.click(botao)
    await waitFor(() => expect(copiar).toHaveBeenCalledWith(SUPORTE_LINK_CLIENTE))
    expect(await screen.findByText('Link copiado.')).toBeTruthy()
  })

  it('texto visível não cita "Claude" e os títulos seguem o padrão', async () => {
    instalarApi({ ativado: false, tecnico: '' })
    const { container } = mostrar()
    await waitFor(() => expect(interruptor().disabled).toBe(false))
    expect(container.textContent).not.toMatch(/claude/i)
    for (const titulo of ['Suporte Remoto', 'Seu Nome', 'Link para o Cliente']) {
      expect(container.textContent).toContain(titulo)
    }
  })

  it('onde o suporte não existe (app do celular), a seção não aparece', () => {
    ;(window as unknown as { api: unknown }).api = {}
    const { container } = mostrar()
    expect(container.querySelector('.suporte-secao')).toBeNull()
  })
})
