// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { SuporteStatus } from '@shared/suporteRemoto'
import { UiProvider } from '../ui/UiProvider'
import { SuporteRemotoAvisos } from './SuporteRemotoAvisos'
import { FINANCEIRO, JOAQUIM, LIGADO, RECEPCAO, SEM_SESSAO, faixa, instalarApi, mostrar } from './faixa.testkit'

const abrirSeletor = async (nome = 'Conectar a…'): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: nome }))
}

afterEach(cleanup)

describe('SuporteRemotoFaixa — quando aparece', () => {
  it('recurso desligado: nada na conversa', async () => {
    const { api } = instalarApi({ ativado: false, tecnico: '' })
    mostrar()
    await waitFor(() => expect(api.getSuporteAjustes).toHaveBeenCalled())
    expect(faixa()).toBeNull()
  })

  it('ligar em Configurações faz a faixa aparecer sem recarregar', async () => {
    const tela = instalarApi({ ativado: false, tecnico: '' })
    mostrar()
    await waitFor(() => expect(tela.api.onSuporteAjustesMudou).toHaveBeenCalled())
    tela.ajustes(LIGADO)
    expect(await screen.findByRole('button', { name: 'Conectar a…' })).toBeTruthy()
  })

  it('sessão de pé em outra conversa: aparece aqui e "Usar Aqui" traz a mesma máquina', async () => {
    const { api } = instalarApi(LIGADO, { estado: 'conectado', convId: 'conv-b', codigo: '482917305', pc: 'PC-DA-MARIA' })
    mostrar('conv-a')
    expect(await screen.findByText(/Em outra conversa/)).toBeTruthy()
    // Encerrar daqui derrubaria o atendimento da outra conversa.
    expect(screen.queryByRole('button', { name: 'Encerrar' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Usar Aqui' }))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', '482917305'))
  })

  it('pedido em curso em outra conversa: esta conecta em outra máquina sem esperar', async () => {
    const { api } = instalarApi(LIGADO, { estado: 'aguardando', convId: 'conv-b', codigo: RECEPCAO.codigo }, [RECEPCAO, JOAQUIM])
    mostrar('conv-a')
    await abrirSeletor()
    expect(faixa()?.textContent).not.toContain('Aguardando')
    fireEvent.click(await screen.findByText('Seu Joaquim (casa)'))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', JOAQUIM.codigo))
  })

  it('com sessão em outra conversa, conectar em outra máquina não pede para encerrar nada', async () => {
    const { api } = instalarApi(LIGADO, { estado: 'conectado', convId: 'conv-b', codigo: RECEPCAO.codigo }, [RECEPCAO, JOAQUIM])
    mostrar('conv-a')
    await screen.findByText(/Em outra conversa/)
    await abrirSeletor()
    expect(screen.getAllByText('Conectada')).toHaveLength(1)
    fireEvent.click(await screen.findByText('Seu Joaquim (casa)'))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', JOAQUIM.codigo))
    expect(api.desconectarSuporte).not.toHaveBeenCalled()
  })

  it('várias conectadas: cada conversa mostra a sua, e a que não tem nenhuma mostra quantas são', async () => {
    const sessoes = [
      { id: '1', estado: 'conectado' as const, convId: 'conv-b', codigo: RECEPCAO.codigo },
      { id: '2', estado: 'conectado' as const, convId: 'conv-c', codigo: FINANCEIRO.codigo }
    ]
    const { api } = instalarApi(LIGADO, sessoes, [RECEPCAO, FINANCEIRO])
    const { unmount } = mostrar('conv-a')
    expect(await screen.findByText('2 máquinas conectadas em outras conversas')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Encerrar' })).toBeNull()
    unmount()
    mostrar('conv-c')
    expect(await screen.findByText('Financeiro')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))
    await waitFor(() => expect(api.desconectarSuporte).toHaveBeenCalledWith('2', undefined))
  })

  it('onde o suporte não existe (app do celular), não quebra nem aparece', () => {
    ;(window as unknown as { api: unknown }).api = {}
    mostrar()
    expect(faixa()).toBeNull()
  })
})

describe('SuporteRemotoFaixa — cada estado', () => {
  it('sem sessão e sem histórico: o seletor abre só com "Novo código", em grupos de três', async () => {
    const { api } = instalarApi(LIGADO)
    mostrar()
    await abrirSeletor()
    expect(faixa()?.getAttribute('data-estado')).toBe('desligado')
    expect(screen.queryByLabelText('Buscar máquina')).toBeNull()
    expect(screen.getByText('Novo código')).toBeTruthy()
    const campo = screen.getByLabelText('Código do cliente') as HTMLInputElement
    expect(document.activeElement).toBe(campo)
    fireEvent.change(campo, { target: { value: '482-917.305 99x' } })
    expect(campo.value).toBe('482 917 305')
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledWith('conv-a', '482917305'))
  })

  it('código incompleto não vai ao main: toast de erro, foco de volta no campo', async () => {
    const { api } = instalarApi(LIGADO)
    mostrar()
    await abrirSeletor()
    const campo = screen.getByLabelText('Código do cliente') as HTMLInputElement
    fireEvent.change(campo, { target: { value: '4829' } })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText(/O código tem 9 dígitos/)).toBeTruthy()
    expect(api.conectarSuporte).not.toHaveBeenCalled()
    expect(campo.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(campo)
  })

  it('falha ao conectar vira toast; recusa do cliente não repete o toast', async () => {
    const { api } = instalarApi(LIGADO)
    mostrar()
    await abrirSeletor()
    fireEvent.change(screen.getByLabelText('Código do cliente'), { target: { value: '482917305' } })
    api.conectarSuporte.mockResolvedValueOnce({ ok: false, mensagem: 'Nenhum cliente com esse código.' })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByText('Nenhum cliente com esse código.')).toBeTruthy()
    expect(screen.queryByRole('alert', { name: /Nenhum cliente/ })).toBeNull()

    await abrirSeletor()
    fireEvent.change(screen.getByLabelText('Código do cliente'), { target: { value: '482917305' } })
    api.conectarSuporte.mockResolvedValueOnce({ ok: false, mensagem: 'O cliente não permitiu o acesso.', avisado: true })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    await waitFor(() => expect(api.conectarSuporte).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('O cliente não permitiu o acesso.')).toBeNull()
  })

  it('conectando e aguardando: o nome da máquina do histórico e Cancelar', async () => {
    const tela = instalarApi(LIGADO, SEM_SESSAO, [RECEPCAO])
    mostrar()
    await screen.findByRole('button', { name: 'Conectar a…' })
    await waitFor(() => expect(tela.api.getSuporteHistorico).toHaveBeenCalled())
    tela.status({ estado: 'conectando', convId: 'conv-a', codigo: RECEPCAO.codigo })
    expect(faixa()?.textContent).toContain('Conectando a Recepção — Dra. Ana…')
    expect(screen.queryByRole('button', { name: 'Conectar a…' })).toBeNull()
    tela.status({ estado: 'aguardando', convId: 'conv-a', codigo: RECEPCAO.codigo })
    expect(faixa()?.textContent).toContain('Aguardando Recepção — Dra. Ana permitir…')
    tela.status({ estado: 'aguardando', convId: 'conv-a' })
    expect(screen.getByText('Aguardando o cliente permitir…')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(tela.api.desconectarSuporte).toHaveBeenCalledTimes(1))
  })

  it('conectado: nome, selo "Sem perguntar", chips do que foi liberado e Encerrar', async () => {
    const tela = instalarApi(
      LIGADO,
      {
        estado: 'conectado',
        convId: 'conv-a',
        codigo: RECEPCAO.codigo,
        confiavel: true,
        pc: 'RECEPCAO-01',
        admin: true,
        recursos: { tela: 'ligado', comandos: 'ligado', chrome: 'ligado', celular: 'travado' }
      },
      [RECEPCAO]
    )
    mostrar()
    expect(await screen.findByText('Recepção — Dra. Ana')).toBeTruthy()
    expect(faixa()?.getAttribute('data-estado')).toBe('conectado')
    expect(screen.getByText('Sem perguntar')).toBeTruthy()
    for (const chip of ['Tela', 'Comandos', 'Chrome', 'Administrador']) expect(screen.getByText(chip)).toBeTruthy()
    expect(screen.queryByText('Celular')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Encerrar' }))
    await waitFor(() => expect(tela.api.desconectarSuporte).toHaveBeenCalledTimes(1))
  })

  it('conectado sem histórico nem confiança: o PC do cliente, sem selo', async () => {
    instalarApi(LIGADO, { estado: 'conectado', convId: 'conv-a', pc: 'PC-DA-MARIA' })
    mostrar()
    expect(await screen.findByText('PC-DA-MARIA')).toBeTruthy()
    expect(screen.queryByText('Sem perguntar')).toBeNull()
  })

  it('Trocar máquina pede confirmação no modal do app: Continuar aqui não mexe, Trocar encerra e conecta', async () => {
    const tela = instalarApi(LIGADO, { estado: 'conectado', convId: 'conv-a', codigo: RECEPCAO.codigo, pc: 'RECEPCAO-01' }, [RECEPCAO, JOAQUIM])
    mostrar()
    await screen.findByText('Recepção — Dra. Ana')
    await abrirSeletor('Trocar máquina')
    fireEvent.click(screen.getByText('Seu Joaquim (casa)'))
    expect(await screen.findByText('Encerrar a sessão com Recepção — Dra. Ana e conectar em Seu Joaquim (casa)?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continuar aqui' }))
    await waitFor(() => expect(screen.queryByText(/Encerrar a sessão com/)).toBeNull())
    expect(tela.api.desconectarSuporte).not.toHaveBeenCalled()

    await abrirSeletor('Trocar máquina')
    fireEvent.click(screen.getByText('Seu Joaquim (casa)'))
    fireEvent.click(await screen.findByRole('button', { name: 'Trocar' }))
    await waitFor(() => expect(tela.api.conectarSuporte).toHaveBeenCalledWith('conv-a', JOAQUIM.codigo))
    expect(tela.api.desconectarSuporte).toHaveBeenCalledTimes(1)
    expect(tela.api.desconectarSuporte.mock.invocationCallOrder[0]).toBeLessThan(tela.api.conectarSuporte.mock.invocationCallOrder[0])
    // Só esta conversa sai: se outra divide a máquina, ela continua conectada.
    expect(tela.api.desconectarSuporte).toHaveBeenCalledWith('1', 'conv-a')
  })

  it('Trocar para a mesma máquina só fecha a lista', async () => {
    const tela = instalarApi(LIGADO, { estado: 'conectado', convId: 'conv-a', codigo: RECEPCAO.codigo }, [RECEPCAO])
    mostrar()
    await screen.findByText('Recepção — Dra. Ana', { selector: 'strong' })
    await abrirSeletor('Trocar máquina')
    fireEvent.click(screen.getByRole('option'))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.queryByText(/Encerrar a sessão com/)).toBeNull()
    expect(tela.api.conectarSuporte).not.toHaveBeenCalled()
  })

  it('caiu: avisa, deixa escolher outra máquina e dispensar', async () => {
    const tela = instalarApi(LIGADO, { estado: 'caiu', convId: 'conv-a', aviso: { n: 1, tipo: 'caiu', texto: 'A conexão com o computador do cliente caiu.' } })
    mostrar()
    expect(await screen.findByText('A conexão com o cliente caiu.')).toBeTruthy()
    expect(faixa()?.getAttribute('data-estado')).toBe('caiu')
    expect(screen.getByRole('button', { name: 'Conectar a…' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar' }))
    await waitFor(() => expect(tela.api.desconectarSuporte).toHaveBeenCalledTimes(1))
  })

  it('texto visível nunca cita "Claude"', async () => {
    const tela = instalarApi(LIGADO, SEM_SESSAO, [RECEPCAO])
    const { container } = mostrar()
    await abrirSeletor()
    expect(container.textContent).not.toMatch(/claude/i)
    for (const status of [{ estado: 'aguardando', convId: 'conv-a' }, { estado: 'conectado', convId: 'conv-a', pc: 'PC', confiavel: true }, { estado: 'caiu', convId: 'conv-a' }] as SuporteStatus[]) {
      tela.status(status)
      expect(container.textContent).not.toMatch(/claude/i)
    }
  })
})

describe('SuporteRemotoAvisos — toasts', () => {
  const comAvisos = () =>
    render(
      <UiProvider>
        <SuporteRemotoAvisos />
      </UiProvider>
    )

  it('conectou, o cliente recusou, o cliente encerrou e a sessão caiu: um toast cada', async () => {
    const tela = instalarApi(LIGADO)
    comAvisos()
    await waitFor(() => expect(tela.api.onSuporteStatusMudou).toHaveBeenCalled())
    await waitFor(() => expect(tela.api.getSuporteStatus).toHaveBeenCalled())

    tela.status({ estado: 'conectado', convId: 'conv-a', pc: 'PC-DA-MARIA' })
    expect(await screen.findByText('Conectado ao computador PC-DA-MARIA.')).toBeTruthy()

    tela.status({ estado: 'caiu', convId: 'conv-a', aviso: { n: 1, tipo: 'caiu', texto: 'A conexão com o computador do cliente caiu.' } })
    expect(await screen.findByText('PC-DA-MARIA: A conexão com o computador do cliente caiu.')).toBeTruthy()

    tela.status({ estado: 'desligado', convId: null, aviso: { n: 2, tipo: 'recusado', texto: 'O cliente não permitiu o acesso (ou não respondeu em 1 minuto).' } })
    expect(await screen.findByText(/O cliente não permitiu o acesso/)).toBeTruthy()

    tela.status({ estado: 'desligado', convId: null, aviso: { n: 3, tipo: 'encerrado', texto: 'O cliente encerrou a sessão de suporte.' } })
    expect(await screen.findByText('O cliente encerrou a sessão de suporte.')).toBeTruthy()
  })

  it('o mesmo aviso não repete, erro de código não vira toast e o estado de quando a tela abriu não é novidade', async () => {
    const aviso = { n: 7, tipo: 'caiu' as const, texto: 'A conexão com o computador do cliente caiu.' }
    const tela = instalarApi(LIGADO, { estado: 'caiu', convId: 'conv-a', aviso })
    comAvisos()
    await waitFor(() => expect(tela.api.getSuporteStatus).toHaveBeenCalled())
    await act(async () => undefined)
    expect(screen.queryByText(aviso.texto)).toBeNull()
    // Reenvio do mesmo estado (ex.: recurso mudou): nada de toast.
    tela.status({ estado: 'caiu', convId: 'conv-a', aviso })
    expect(screen.queryByText(aviso.texto)).toBeNull()
    tela.status({ estado: 'desligado', convId: null, aviso: { n: 8, tipo: 'erro', texto: 'Nenhum cliente com esse código.' } })
    expect(screen.queryByText('Nenhum cliente com esse código.')).toBeNull()
  })
})
