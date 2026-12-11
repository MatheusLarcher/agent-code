import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FundoAlertaCard, type FundoAlerta } from './FundoAlertaNote'
import { FUNDO_PARAR_FALHOU, pararFundo } from '../useFundoAlerta'
import type { Conversation } from '../types'

const alerta: FundoAlerta = { kind: 'fundo-alerta', id: 'a1', taskId: 't1', titulo: 'Testes', texto: '"Testes" está sem progresso há 30 min.' }

describe('FundoAlertaCard', () => {
  it('mostra o texto e "Parar tarefa"; parou → vira "parada por você" sem botão', async () => {
    const parar = vi.fn(async () => true)
    render(<FundoAlertaCard m={alerta} parar={parar} />)
    expect(screen.getByText(/sem progresso há 30 min/)).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Parar tarefa' })))
    expect(parar).toHaveBeenCalledWith(alerta)
    expect(screen.getByText('Tarefa em segundo plano parada por você')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('não parou → o botão volta', async () => {
    render(<FundoAlertaCard m={alerta} parar={async () => false} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Parar tarefa' })))
    expect(screen.getByRole('button', { name: 'Parar tarefa' })).toBeTruthy()
  })

  it('já parada no histórico: sem botão', () => {
    render(<FundoAlertaCard m={{ ...alerta, parada: true }} parar={async () => true} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('pararFundo', () => {
  const conv = { id: 'c1', messages: [alerta] } as unknown as Conversation

  it('para só a tarefa do aviso, na conversa dona, e grava "parada"', async () => {
    const stopTask = vi.fn(async () => true)
    const patchConv = vi.fn()
    const notify = vi.fn()
    expect(await pararFundo({ convsRef: { current: [conv] }, patchConv, notify, stopTask }, alerta)).toBe(true)
    expect(stopTask).toHaveBeenCalledWith('c1', 't1')
    const patched = patchConv.mock.calls[0][1](conv) as Conversation
    expect(patched.messages[0]).toMatchObject({ kind: 'fundo-alerta', parada: true })
    expect(notify).toHaveBeenCalledWith('sucesso', expect.any(String))
  })

  it('falhou → toast de erro e nada gravado', async () => {
    const patchConv = vi.fn()
    const notify = vi.fn()
    expect(await pararFundo({ convsRef: { current: [conv] }, patchConv, notify, stopTask: async () => false }, alerta)).toBe(false)
    expect(notify).toHaveBeenCalledWith('erro', FUNDO_PARAR_FALHOU)
    expect(patchConv).not.toHaveBeenCalled()
  })
})
