// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RestoreError } from './backup/restore/types'
import { backupFilesIn, registerBackupRestoreIpc, type BackupRestoreIpcDeps } from './backupRestoreIpc'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-restaurar-ipc-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function setup(overrides: Partial<BackupRestoreIpcDeps> = {}) {
  const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
  registerBackupRestoreIpc({
    ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) },
    channels: { pickFiles: 'p', inspect: 'i', restore: 'r' },
    pickPaths: async () => null,
    withRestoreDeps: async () => {
      throw new Error('não deveria rodar')
    },
    inspectDeps: () => ({ workDir: () => root, backupKey: () => null }),
    log: () => undefined,
    ...overrides
  })
  return (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)
}

describe('IPC da restauração', () => {
  it('pedido inválido não chega à restauração', async () => {
    const run = vi.fn()
    const call = setup({ withRestoreDeps: run as never })
    expect(await call('r', { files: [], groups: ['conversas'] })).toEqual({ ok: false, error: 'Pedido de restauração inválido.' })
    expect(await call('r', { files: ['/a.zip'], groups: ['tudo'] })).toEqual({ ok: false, error: 'Pedido de restauração inválido.' })
    expect(await call('r', { files: ['/a', '/b', '/c'], groups: ['conversas'] })).toMatchObject({ ok: false })
    expect(run).not.toHaveBeenCalled()
  })

  it('falha da restauração vira a frase da tela, nunca exceção', async () => {
    const call = setup({
      withRestoreDeps: async () => {
        throw new RestoreError('O arquivo está corrompido. Nada foi alterado.')
      }
    })
    expect(await call('r', { files: ['/a.zip'], groups: ['conversas'] })).toEqual({ ok: false, error: 'O arquivo está corrompido. Nada foi alterado.' })
  })

  it('pasta: lista só os backups, do mais novo para o mais velho', async () => {
    for (const name of [
      'AgentCode-backup-2026-12-01_PC-conversas.zip',
      'AgentCode-backup-2026-12-03_PC-restante.zip.acenc',
      'AgentCode-backup-2026-12-03_PC-conversas.zip.acenc',
      'outra-coisa.zip',
      'AgentCode-backup-2026-12-02_PC-conversas.zip.partial'
    ]) {
      await writeFile(join(root, name), 'x')
    }
    const names = (await backupFilesIn(root)).map((path) => path.split(/[\\/]/).pop())
    expect(names.slice(0, 2).sort()).toEqual(['AgentCode-backup-2026-12-03_PC-conversas.zip.acenc', 'AgentCode-backup-2026-12-03_PC-restante.zip.acenc'])
    expect(names[2]).toBe('AgentCode-backup-2026-12-01_PC-conversas.zip')
    expect(names).toHaveLength(3)
    expect(await setup({ pickPaths: async () => [root] })('p', 'pasta')).toHaveLength(3)
    expect(await setup()('p', 'qualquer')).toBeNull()
  })
})
