import type { IpcMain } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { Channels } from '../../shared/ipc'
import { registerPonytailIpc } from './ponytailIpc'
import type { RodarCli } from './ponytail'

function ipcFalso(): { ipcMain: IpcMain; chamar: (canal: string) => Promise<unknown> } {
  const handlers = new Map<string, () => Promise<unknown>>()
  const ipcMain = { handle: (canal: string, fn: () => Promise<unknown>) => void handlers.set(canal, fn) } as unknown as IpcMain
  return { ipcMain, chamar: (canal) => handlers.get(canal)!() }
}

describe('registerPonytailIpc', () => {
  it('instalar: roda o instalador nas pastas e devolve ok quando nenhuma falhou', async () => {
    const { ipcMain, chamar } = ipcFalso()
    const rodar: RodarCli = vi.fn(async () => ({ code: 0, stderr: '' }))
    registerPonytailIpc(ipcMain, { pastas: () => ['C:\nao-existe-a', 'C:\nao-existe-b'], rodar })
    expect(await chamar(Channels.ponytailInstalar)).toEqual({ ok: true })
    expect(rodar).toHaveBeenCalled()
  })

  it('instalar: sem internet devolve ok falso, sem lançar', async () => {
    const { ipcMain, chamar } = ipcFalso()
    const rodar: RodarCli = async () => ({ code: 1, stderr: 'offline' })
    registerPonytailIpc(ipcMain, { pastas: () => ['C:\nao-existe-a'], rodar })
    expect(await chamar(Channels.ponytailInstalar)).toEqual({ ok: false })
  })
})
