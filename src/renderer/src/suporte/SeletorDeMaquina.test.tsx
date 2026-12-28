// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { SUPORTE_PRESENCA_INTERVALO_MS } from '@shared/suporteRemoto'
import { FINANCEIRO, JOAQUIM, LIGADO, RECEPCAO, SEM_SESSAO, instalarApi, mostrar } from './faixa.testkit'
import { haQuanto } from './useMaquinasSuporte'

const TODAS = [RECEPCAO, FINANCEIRO, JOAQUIM]

async function abrir(maquinas = TODAS) {
  const tela = instalarApi(LIGADO, SEM_SESSAO, maquinas)
  mostrar()
  const gatilho = await screen.findByRole('button', { name: 'Conectar a…' })
  await waitFor(() => expect(tela.api.getSuporteHistorico).toHaveBeenCalled())
  await act(async () => undefined)
  fireEvent.click(gatilho)
  return { ...tela, gatilho, busca: () => screen.getByLabelText('Buscar máquina') as HTMLInputElement }
}
const opcoes = (): HTMLElement[] => screen.queryAllByRole('option')
const nomes = (): string[] => opcoes().map((o) => o.querySelector('.suporte-item-nome')?.textContent ?? '')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('SeletorDeMaquina — a lista', () => {
  it('cada máquina: apelido, PC, código 3×3, quando foi, selo e ponto só nas confiáveis', async () => {
    await abrir()
    expect(nomes()).toEqual(['Recepção — Dra. Ana', 'Financeiro', 'Seu Joaquim (casa)'])
    const recepcao = within(opcoes()[0])
    expect(recepcao.getByText('RECEPCAO-01')).toBeTruthy()
    expect(recepcao.getByText('482 917 305')).toBeTruthy()
    expect(recepcao.getByText('há 2 dias')).toBeTruthy()
    expect(recepcao.getByText('Sem perguntar')).toBeTruthy()
    expect(recepcao.getByRole('img')).toBeTruthy()
    const joaquim = within(opcoes()[2])
    expect(joaquim.queryByText('Sem perguntar')).toBeNull()
    expect(joaquim.queryByRole('img')).toBeNull()
    expect(opcoes()[0].getAttribute('aria-selected')).toBe('true')
  })

  it('busca sem caixa e sem acento nos dois sentidos, em todos os campos, código com ou sem espaço', async () => {
    const { busca } = await abrir()
    const buscar = (texto: string): string[] => {
      fireEvent.change(busca(), { target: { value: texto } })
      return nomes()
    }
    expect(buscar('recepcao')).toEqual(['Recepção — Dra. Ana'])
    expect(buscar('RECEPÇÃO')).toEqual(['Recepção — Dra. Ana'])
    expect(buscar('joaquím')).toEqual(['Seu Joaquim (casa)'])
    expect(buscar('fin-note')).toEqual(['Financeiro'])
    expect(buscar('windows 10')).toEqual(['Seu Joaquim (casa)'])
    expect(buscar('482 917')).toEqual(['Recepção — Dra. Ana'])
    expect(buscar('x482917305')).toEqual([])
    expect(screen.getByText('Nenhuma máquina com esse nome. Use um código novo abaixo.')).toBeTruthy()
  })

  it('clique numa máquina conecta nela e fecha a lista', async () => {
    const { api } = await abrir()
    fireEvent.click(screen.getByText('Financeiro'))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', FINANCEIRO.codigo))
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('clique fora fecha a lista', async () => {
    await abrir()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('SeletorDeMaquina — teclado', () => {
  it('abre com foco na busca; setas mudam a ativa; Enter conecta nela', async () => {
    const { api, busca } = await abrir()
    expect(document.activeElement).toBe(busca())
    fireEvent.keyDown(busca(), { key: 'ArrowDown' })
    expect(opcoes()[1].getAttribute('aria-selected')).toBe('true')
    expect(busca().getAttribute('aria-activedescendant')).toBe(opcoes()[1].id)
    fireEvent.keyDown(busca(), { key: 'ArrowUp' })
    fireEvent.keyDown(busca(), { key: 'ArrowUp' })
    expect(opcoes()[2].getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(busca(), { key: 'Enter' })
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', JOAQUIM.codigo))
  })

  it('Esc fecha e devolve o foco ao botão; seta para baixo no botão abre', async () => {
    const { busca, gatilho } = await abrir()
    fireEvent.keyDown(busca(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(gatilho)
    fireEvent.keyDown(gatilho, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('um dígito com a busca vazia cai no campo do código, que também filtra a lista', async () => {
    const { busca } = await abrir()
    fireEvent.keyDown(busca(), { key: '4' })
    const codigo = screen.getByLabelText('Código do cliente') as HTMLInputElement
    expect(document.activeElement).toBe(codigo)
    expect(codigo.value).toBe('4')
    fireEvent.change(codigo, { target: { value: '48' } })
    expect(nomes()).toEqual(['Recepção — Dra. Ana'])
    fireEvent.keyDown(codigo, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('um dígito no botão fechado abre a lista com ele no campo do código', async () => {
    instalarApi(LIGADO, SEM_SESSAO, TODAS)
    mostrar()
    const gatilho = await screen.findByRole('button', { name: 'Conectar a…' })
    fireEvent.keyDown(gatilho, { key: '7' })
    const codigo = screen.getByLabelText('Código do cliente') as HTMLInputElement
    expect(codigo.value).toBe('7')
    expect(document.activeElement).toBe(codigo)
  })
})

describe('SeletorDeMaquina — presença', () => {
  it('ponto verde para quem está online, cinza para quem não está; sem confiança, sem consulta', async () => {
    const tela = instalarApi(LIGADO, SEM_SESSAO, TODAS)
    tela.api.presencaSuporte.mockResolvedValue([RECEPCAO.codigo])
    mostrar()
    await waitFor(() => expect(tela.api.getSuporteHistorico).toHaveBeenCalled())
    await act(async () => undefined)
    expect(tela.api.presencaSuporte).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Conectar a…' }))
    expect(await screen.findByLabelText('Online agora')).toBeTruthy()
    expect(screen.getByLabelText('Desligado ou programa fechado')).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(2)
  })

  it('consulta a cada intervalo só com a lista aberta e para quando ela fecha', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const { api, busca } = await abrir()
    await waitFor(() => expect(api.presencaSuporte).toHaveBeenCalledTimes(1))
    act(() => vi.advanceTimersByTime(SUPORTE_PRESENCA_INTERVALO_MS))
    expect(api.presencaSuporte).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(busca(), { key: 'Escape' })
    act(() => vi.advanceTimersByTime(SUPORTE_PRESENCA_INTERVALO_MS * 3))
    expect(api.presencaSuporte).toHaveBeenCalledTimes(2)
  })

  it('sem nenhuma máquina confiável, a presença nem é consultada', async () => {
    const { api } = await abrir([JOAQUIM])
    await act(async () => undefined)
    expect(api.presencaSuporte).not.toHaveBeenCalled()
  })
})

describe('SeletorDeMaquina — renomear e tirar da lista', () => {
  it('F2 renomeia a ativa: Enter salva; erro do main vira toast', async () => {
    const { api, busca } = await abrir()
    fireEvent.keyDown(busca(), { key: 'F2' })
    const campo = screen.getByLabelText('Nome para RECEPCAO-01') as HTMLInputElement
    expect(document.activeElement).toBe(campo)
    fireEvent.change(campo, { target: { value: 'Recepção nova' } })
    api.renomearMaquinaSuporte.mockResolvedValueOnce({ ok: false, mensagem: 'O nome pode ter até 60 letras.' })
    fireEvent.keyDown(campo, { key: 'Enter' })
    await waitFor(() => expect(api.renomearMaquinaSuporte).toHaveBeenCalledWith(RECEPCAO.codigo, 'Recepção nova'))
    expect(api.renomearMaquinaSuporte).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('O nome pode ter até 60 letras.')).toBeTruthy()
    expect(screen.queryByLabelText('Nome para RECEPCAO-01')).toBeNull()
  })

  it('sem apelido, o campo abre com o nome do PC; Enter sem mexer não grava', async () => {
    const { api, busca } = await abrir([{ ...RECEPCAO, apelido: '' }])
    fireEvent.keyDown(busca(), { key: 'F2' })
    const campo = screen.getByLabelText('Nome para RECEPCAO-01') as HTMLInputElement
    expect(campo.value).toBe('RECEPCAO-01')
    fireEvent.keyDown(campo, { key: 'Enter' })
    await act(async () => undefined)
    expect(api.renomearMaquinaSuporte).not.toHaveBeenCalled()
  })

  it('Esc no nome desiste sem salvar; o lápis também abre o campo', async () => {
    const { api } = await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Renomear Financeiro' }))
    const campo = screen.getByLabelText('Nome para FIN-NOTE')
    fireEvent.change(campo, { target: { value: 'Outro' } })
    fireEvent.keyDown(campo, { key: 'Escape' })
    expect(screen.queryByLabelText('Nome para FIN-NOTE')).toBeNull()
    expect(screen.getByRole('listbox')).toBeTruthy()
    await act(async () => undefined)
    expect(api.renomearMaquinaSuporte).not.toHaveBeenCalled()
    expect(api.conectarSuporte).not.toHaveBeenCalled()
  })

  it('Delete (busca vazia) pede confirmação no modal do app e só então tira da lista', async () => {
    const { api, busca } = await abrir()
    fireEvent.keyDown(busca(), { key: 'Delete' })
    expect(await screen.findByText(/Recepção — Dra. Ana sai da lista deste computador/)).toBeTruthy()
    // O modal não fecha a lista por baixo.
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Manter' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manter' }))
    await waitFor(() => expect(screen.queryByText(/sai da lista/)).toBeNull())
    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(api.removerMaquinaSuporte).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Tirar Seu Joaquim (casa) da lista' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Tirar da lista' }))
    await waitFor(() => expect(api.removerMaquinaSuporte).toHaveBeenCalledWith(JOAQUIM.codigo))
    expect(api.conectarSuporte).not.toHaveBeenCalled()
  })

  it('a lista acompanha o histórico que muda no main', async () => {
    const { historico } = await abrir()
    historico([FINANCEIRO])
    expect(nomes()).toEqual(['Financeiro'])
  })
})

describe('haQuanto', () => {
  const agora = Date.UTC(2026, 11, 14, 15)
  it.each([
    [10_000, 'agora'],
    [5 * 60_000, 'há 5 min'],
    [3 * 3_600_000, 'há 3 h'],
    [26 * 3_600_000, 'ontem'],
    [4 * 86_400_000, 'há 4 dias'],
    [8 * 86_400_000, 'há 1 semana'],
    [21 * 86_400_000, 'há 3 semanas'],
    [40 * 86_400_000, 'há 1 mês'],
    [100 * 86_400_000, 'há 3 meses'],
    [-5_000, 'agora']
  ])('%i ms atrás → %s', (passou, texto) => {
    expect(haQuanto(agora - passou, agora)).toBe(texto)
  })
})
