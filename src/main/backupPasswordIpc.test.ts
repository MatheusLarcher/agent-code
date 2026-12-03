// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IpcMain } from 'electron'

const runtime = vi.hoisted(() => ({
  backupPasswordStatus: vi.fn(),
  setBackupPassword: vi.fn(),
  changeBackupPassword: vi.fn(),
  removeBackupPassword: vi.fn()
}))
vi.mock('./memory/memoryRuntime', () => runtime)

import { registerBackupPasswordIpc, type BackupPasswordIpcDeps } from './backupPasswordIpc'

// Só compila se o `ipcMain` de verdade servir no lugar do falso.
const _real: BackupPasswordIpcDeps['ipcMain'] = null as unknown as IpcMain
void _real

const channels = {
  status: 'backup:password-status',
  set: 'backup:password-set',
  change: 'backup:password-change',
  remove: 'backup:password-remove'
}

function setup() {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  registerBackupPasswordIpc({ ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) }, channels })
  return (channel: string, ...args: unknown[]) => handlers.get(channel)!(null, ...args)
}

beforeEach(() => {
  for (const fn of Object.values(runtime)) fn.mockReset()
  runtime.setBackupPassword.mockResolvedValue({ ok: true })
  runtime.changeBackupPassword.mockResolvedValue({ ok: true })
  runtime.removeBackupPassword.mockResolvedValue({ ok: true })
})

describe('IPC da senha do backup', () => {
  it('registra os quatro canais recebidos por parâmetro', () => {
    const handlers: string[] = []
    registerBackupPasswordIpc({ ipcMain: { handle: (channel) => void handlers.push(channel) }, channels })
    expect(handlers.sort()).toEqual(Object.values(channels).sort())
  })

  it('situação: devolve o que a regra diz', async () => {
    const status = { set: true, canStore: true, cloud: false, pendingRestore: false }
    runtime.backupPasswordStatus.mockResolvedValue(status)
    expect(await setup()(channels.status)).toEqual(status)
  })

  it('definir, trocar e remover repassam a senha e o resultado da regra', async () => {
    const call = setup()
    expect(await call(channels.set, 'senha-nova-bem-longa')).toEqual({ ok: true })
    expect(runtime.setBackupPassword).toHaveBeenCalledWith('senha-nova-bem-longa')

    runtime.changeBackupPassword.mockResolvedValue({ ok: false, error: 'A senha atual está incorreta.' })
    expect(await call(channels.change, { current: 'senha-antiga-longa', next: 'senha-nova-bem-longa' })).toEqual({ ok: false, error: 'A senha atual está incorreta.' })
    expect(runtime.changeBackupPassword).toHaveBeenCalledWith('senha-antiga-longa', 'senha-nova-bem-longa')

    expect(await call(channels.remove, 'senha-nova-bem-longa')).toEqual({ ok: true })
    expect(runtime.removeBackupPassword).toHaveBeenCalledWith('senha-nova-bem-longa')
  })

  it('entrada inválida não chega à regra', async () => {
    const call = setup()
    const invalid = { ok: false, error: 'Senha inválida.' }
    for (const bad of [undefined, null, 42, '', 'x'.repeat(1025), { password: 'x' }, ['senha-nova-bem-longa']]) {
      expect(await call(channels.set, bad)).toEqual(invalid)
      expect(await call(channels.remove, bad)).toEqual(invalid)
    }
    for (const bad of [
      undefined,
      'senha-nova-bem-longa',
      { current: 'senha-antiga-longa' },
      { current: 'senha-antiga-longa', next: 42 },
      { current: '', next: 'senha-nova-bem-longa' },
      { current: 'senha-antiga-longa', next: 'x'.repeat(1025) },
      { current: 'senha-antiga-longa', next: 'senha-nova-bem-longa', extra: true }
    ]) {
      expect(await call(channels.change, bad)).toEqual(invalid)
    }
    expect(runtime.setBackupPassword).not.toHaveBeenCalled()
    expect(runtime.changeBackupPassword).not.toHaveBeenCalled()
    expect(runtime.removeBackupPassword).not.toHaveBeenCalled()
  })

  it('falha inesperada vira resultado com mensagem, sem a senha no log', async () => {
    const logged: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')))
    runtime.setBackupPassword.mockRejectedValue(new Error('disco cheio'))
    const result = (await setup()(channels.set, 'senha-secreta-do-usuario')) as { ok: boolean; error: string }
    expect(result.ok).toBe(false)
    expect(result.error).toContain('senha do backup')
    expect(logged.join('\n')).toContain('disco cheio')
    expect(logged.join('\n')).not.toContain('senha-secreta-do-usuario')
    spy.mockRestore()
  })
})
