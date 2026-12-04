import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { BackupInspectionDto } from '@shared/backup'
import { RestoreDialog, setKeyOf } from './RestoreDialog'

const CONVERSAS = '/pasta/AgentCode-backup-2026-12-03_PC-conversas.zip'
const RESTANTE = '/pasta/AgentCode-backup-2026-12-03_PC-restante.zip.acenc'
const VELHO = '/pasta/AgentCode-backup-2026-12-01_PC-conversas.zip'

const inspection = (needsPassword = false): BackupInspectionDto => ({
  needsPassword,
  groups: needsPassword ? ['conversas'] : ['conversas', 'memorias-cofre', 'extras'],
  files: [
    { path: CONVERSAS, name: 'c', archive: 'conversas', encrypted: false, createdAt: '2026-12-03T10:00:00Z', machine: 'PC', appVersion: '1', groups: ['conversas'], sizeBytes: 2048, counts: { conversations: 4 } },
    needsPassword
      ? { path: RESTANTE, name: 'r', archive: null, encrypted: true, createdAt: null, machine: null, appVersion: null, groups: [], sizeBytes: 0, counts: {}, error: 'Este arquivo está protegido por senha. Digite a senha do backup.' }
      : { path: RESTANTE, name: 'r', archive: 'restante', encrypted: true, createdAt: '2026-12-03T10:00:00Z', machine: 'PC', appVersion: '1', groups: ['memorias-cofre', 'extras'], sizeBytes: 4096, counts: { memories: 9 } }
  ]
})

function stubApi(overrides: Record<string, unknown> = {}) {
  const api = {
    backupPickFiles: vi.fn(async () => [CONVERSAS, RESTANTE, VELHO]),
    backupInspect: vi.fn(async (_files: string[], password?: string) => inspection(!password)),
    backupRestore: vi.fn(async () => ({ ok: true, value: { message: 'Backup restaurado. O app vai reiniciar.', safetyFiles: [], pending: [], relaunch: true } })),
    ...overrides
  }
  ;(window as unknown as { api: unknown }).api = api
  return api
}

afterEach(cleanup)

describe('RestoreDialog', () => {
  it('agrupa os dois arquivos do mesmo backup', () => {
    expect(setKeyOf(CONVERSAS)).toBe(setKeyOf(RESTANTE))
    expect(setKeyOf(VELHO)).not.toBe(setKeyOf(CONVERSAS))
  })

  it('pasta → backup mais novo → senha → grupos → restaurar', async () => {
    const api = stubApi()
    render(<RestoreDialog onClose={() => undefined} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Escolher Pasta/ })))
    await waitFor(() => expect(api.backupInspect).toHaveBeenCalledWith([CONVERSAS, RESTANTE], undefined))
    // Arquivo protegido: pede a senha; o grupo do outro arquivo fica desligado.
    const password = await screen.findByLabelText('Senha do backup')
    expect((screen.getByRole('checkbox', { name: /Memórias e cofre/ }) as HTMLInputElement).disabled).toBe(true)
    fireEvent.change(password, { target: { value: 'senha-certa-123' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Abrir' })))
    await waitFor(() => expect((screen.getByRole('checkbox', { name: /Memórias e cofre/ }) as HTMLInputElement).checked).toBe(true))
    // Desmarca Skills e restaura só os outros dois.
    fireEvent.click(screen.getByRole('checkbox', { name: /Skills/ }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restaurar' })))
    expect(api.backupRestore).toHaveBeenCalledWith({ files: [CONVERSAS, RESTANTE], groups: ['conversas', 'memorias-cofre'], password: 'senha-certa-123' })
    expect(await screen.findByText(/O app vai reiniciar/)).toBeTruthy()
  })

  it('falha da restauração aparece e deixa tentar de novo', async () => {
    stubApi({
      backupInspect: vi.fn(async () => inspection(false)),
      backupRestore: vi.fn(async () => ({ ok: false, error: 'O arquivo está corrompido. Nada foi alterado.' }))
    })
    render(<RestoreDialog initialFiles={[CONVERSAS, RESTANTE]} onClose={() => undefined} />)
    const button = await screen.findByRole('button', { name: 'Restaurar' })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    await act(async () => fireEvent.click(button))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Nada foi alterado/)
    expect((screen.getByRole('button', { name: 'Restaurar' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('pasta sem backups: diz o que procurar', async () => {
    stubApi({ backupPickFiles: vi.fn(async () => []) })
    render(<RestoreDialog onClose={() => undefined} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Escolher Pasta/ })))
    expect((await screen.findByRole('alert')).textContent).toMatch(/AgentCode-backup-/)
  })
})
