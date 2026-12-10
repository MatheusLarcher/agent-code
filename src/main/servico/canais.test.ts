/** Canais do modo serviço pela ponte do celular: estado e desligar passam; ligar e sair, não. */
import { describe, expect, it, vi } from 'vitest'
import { Channels } from '../../shared/ipc'
import type { ServicoEstado } from '../../shared/servico'
import { AppIpcBridge, answerAppIpc } from '../remote/appIpcBridge'
import { registrarCanaisServico } from './canais'
import type { ModoServico } from './modoServico'

function montar(): { ponte: AppIpcBridge; modo: { estado: ReturnType<typeof vi.fn>; ligar: ReturnType<typeof vi.fn>; desligar: ReturnType<typeof vi.fn> }; enviar: ReturnType<typeof vi.fn>; mudar: (e: ServicoEstado) => void } {
  const pc = new Map<string, unknown>()
  const ponte = new AppIpcBridge((canal, l) => pc.set(canal, l))
  let ouvinte: (e: ServicoEstado) => void = () => {}
  const modo = {
    estado: vi.fn(async (renovar: boolean) => ({ situacao: 'ligado', sistema: 'windows', renovado: renovar })),
    ligar: vi.fn(),
    desligar: vi.fn(async () => ({ ok: true, mensagem: 'desligado', estado: { situacao: 'desligado' } })),
    onMudou: (cb: (e: ServicoEstado) => void) => {
      ouvinte = cb
      return () => {}
    }
  }
  const enviar = vi.fn()
  registrarCanaisServico({ ipcMain: ponte, modo: modo as unknown as ModoServico, enviar, sair: vi.fn() })
  // O PC continua com os 4 canais na tela.
  expect([...pc.keys()].sort()).toEqual([Channels.servicoDesligar, Channels.servicoEstado, Channels.servicoLigar, Channels.servicoSair].sort())
  return { ponte, modo, enviar, mudar: (e) => ouvinte(e) }
}

const pedir = (ponte: AppIpcBridge, channel: string, args: unknown[] = []): ReturnType<typeof answerAppIpc> =>
  answerAppIpc(JSON.stringify({ channel, args }), (c, a) => ponte.invoke(c, a))

describe('modo serviço pela ponte do celular', () => {
  it('estado (conferido agora) e desligar respondem pelo celular', async () => {
    const { ponte, modo } = montar()
    expect(await pedir(ponte, Channels.servicoEstado, [true])).toEqual({ status: 200, body: { ok: true, result: { situacao: 'ligado', sistema: 'windows', renovado: true } } })
    const r = await pedir(ponte, Channels.servicoDesligar)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, result: { ok: true, estado: { situacao: 'desligado' } } })
    expect(modo.desligar).toHaveBeenCalledTimes(1)
  })

  it('ligar e sair não passam pela ponte (ligar pede a senha da conta no PC)', async () => {
    const { ponte, modo } = montar()
    expect((await pedir(ponte, Channels.servicoLigar, ['senha'])).status).toBe(400)
    expect((await pedir(ponte, Channels.servicoSair, [true])).status).toBe(400)
    expect(modo.ligar).not.toHaveBeenCalled()
    expect(modo.desligar).not.toHaveBeenCalled()
  })

  it('a mudança de estado vai no aviso que o celular recebe', () => {
    const { enviar, mudar } = montar()
    mudar({ situacao: 'quebrado', motivo: 'parou' })
    expect(enviar).toHaveBeenCalledWith(Channels.servicoMudou, { situacao: 'quebrado', motivo: 'parou' })
  })
})
