// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { BackupError } from './backup/errors'
import { registerBackupIpc, type BackupIpcDeps } from './backupIpc'

const channels = {
  status: 's', runNow: 'r', chooseDestination: 'c', snooze: 'z', list: 'l', delete: 'd', welcome: 'w', welcomeDone: 'wd', pendingDismiss: 'p'
}

function setup(service: Partial<BackupIpcDeps['service']>, pickFolder: () => Promise<string | null> = async () => '/nuvem') {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  const status = { health: 'em-dia' }
  registerBackupIpc({
    ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) },
    channels,
    service: { status: vi.fn(async () => status), ...service } as unknown as BackupIpcDeps['service'],
    pickFolder,
    log: () => undefined
  })
  return { call: (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args), status }
}

describe('IPC da rotina de backup', () => {
  it('fazer agora: ok, ou a frase do erro (nunca exceção)', async () => {
    const ok = setup({ runNow: vi.fn(async () => undefined) })
    expect(await ok.call('r')).toEqual({ ok: true })
    const falha = setup({ runNow: vi.fn(async () => Promise.reject(new BackupError('SEM_BANCO', 'O banco não está pronto.'))) })
    expect(await falha.call('r')).toEqual({ ok: false, error: 'O banco não está pronto.' })
    const estranho = setup({ runNow: vi.fn(async () => Promise.reject(new Error('detalhe interno'))) })
    expect(await estranho.call('r')).toEqual({ ok: false, error: expect.not.stringContaining('detalhe interno') })
  })

  it('escolher pasta: cancelado devolve null; escolhida vai para o serviço', async () => {
    const choose = vi.fn(async (dir: string) => dir)
    expect(await setup({ chooseDestination: choose }, async () => null).call('c')).toBeNull()
    expect(await setup({ chooseDestination: choose }).call('c')).toEqual({ ok: true, value: '/nuvem' })
  })

  it('apagar e dispensar pendência validam o id', async () => {
    const remove = vi.fn(async () => undefined)
    const dismiss = vi.fn(async () => ({}) as Awaited<ReturnType<BackupIpcDeps['service']['dismissPending']>>)
    const ipc = setup({ remove, dismissPending: dismiss })
    expect(await ipc.call('d', 42)).toEqual({ ok: false, error: 'Backup inválido.' })
    expect(remove).not.toHaveBeenCalled()
    expect(await ipc.call('d', '2026-12-03_PC')).toEqual({ ok: true })
    expect(await ipc.call('p', 'x'.repeat(500))).toBe(ipc.status)
    expect(dismiss).not.toHaveBeenCalled()
  })
})
