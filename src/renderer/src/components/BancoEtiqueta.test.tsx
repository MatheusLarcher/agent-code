import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { PostgresPublicSettings, StorageStatusDto } from '@shared/ipc'

const status = (over: Partial<StorageStatusDto> = {}): StorageStatusDto =>
  ({ backend: 'sqlite', state: 'sqlite-ready', writable: true, installationId: 'i', targetDatabase: 'agent-code', hasPassword: false, ...over }) as StorageStatusDto
const settings = (target: 'local' | 'cloud'): PostgresPublicSettings =>
  ({ host: '', port: 5432, user: '', maintenanceDatabase: 'postgres', tlsMode: 'require', ca: '', targetDatabase: 'agent-code', hasPassword: false, postgresTarget: target }) as PostgresPublicSettings

function api(s: StorageStatusDto, p: PostgresPublicSettings): void {
  ;(window as unknown as { api: unknown }).api = {
    getStorageStatus: vi.fn(async () => s),
    getPostgresSettings: vi.fn(async () => p),
    onStorageStatusChanged: vi.fn(() => () => undefined)
  }
}

describe('BancoEtiqueta', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('diz onde as conversas estão: este PC, nuvem ou nuvem sem conexão', async () => {
    const { bancoDe } = await import('./BancoEtiqueta')
    expect(bancoDe(status(), settings('local'))).toBe('local')
    expect(bancoDe(status({ backend: 'postgres', state: 'postgres-ready' }), settings('local'))).toBe('local') // postgres embutido = este PC
    expect(bancoDe(status({ backend: 'postgres', state: 'postgres-ready' }), settings('cloud'))).toBe('nuvem')
    expect(bancoDe(status({ backend: 'postgres', state: 'postgres-offline' }), settings('cloud'))).toBe('nuvem-erro')
  })

  it('sem nuvem: avisa uma vez por abertura; "Não mostrar mais" vale para as próximas', async () => {
    api(status({ backend: 'postgres', state: 'postgres-ready' }), settings('local'))
    const { BancoEtiqueta } = await import('./BancoEtiqueta')
    const abrir = vi.fn()
    const { unmount } = render(<BancoEtiqueta onAbrirDados={abrir} />)
    expect(await screen.findByText('Banco: este PC')).toBeTruthy()
    expect(screen.getByText(/estão só neste computador/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText(/Não mostrar/))
    fireEvent.click(screen.getByText('Agora não'))
    expect(screen.queryByText(/estão só neste computador/)).toBeNull()
    unmount()
    render(<BancoEtiqueta onAbrirDados={abrir} />) // outra conversa, mesma abertura: não repete
    await screen.findByText('Banco: este PC')
    expect(screen.queryByText(/estão só neste computador/)).toBeNull()
    expect(localStorage.getItem('agentcode.avisoSemNuvem.oculto')).toBe('1')
    fireEvent.click(screen.getByText('Banco: este PC'))
    expect(abrir).toHaveBeenCalled()
  })

  it('com nuvem conectada: sem aviso', async () => {
    api(status({ backend: 'postgres', state: 'postgres-ready' }), settings('cloud'))
    const { BancoEtiqueta } = await import('./BancoEtiqueta')
    render(<BancoEtiqueta />)
    await waitFor(() => expect(screen.getByText('Banco: nuvem')).toBeTruthy())
    expect(screen.queryByText(/estão só neste computador/)).toBeNull()
  })
})
