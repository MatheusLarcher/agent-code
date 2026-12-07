// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GitSyncAll, syncOne } from './GitSyncAll'
import { __resetGitStore } from './gitStatusStore'

const repo = (o: Partial<{ changed: number; ahead: number; behind: number; hasOrigin: boolean }>): unknown => ({
  kind: 'repo', changed: 0, ahead: 0, behind: 0, hasOrigin: true, ...o
})
let api: Record<string, ReturnType<typeof vi.fn>>
beforeEach(() => {
  __resetGitStore(async () => ({ kind: 'not-repo' }))
  api = { gitFetch: vi.fn(async () => undefined), gitState: vi.fn(), gitPull: vi.fn(), gitPush: vi.fn(), gitNetworkInfo: vi.fn(async () => null) }
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(cleanup)

describe('syncOne', () => {
  it('baixa e depois envia o que já estava salvo', async () => {
    api.gitState.mockResolvedValue(repo({ behind: 2, ahead: 1 }))
    api.gitPull.mockResolvedValue({ ok: true, ahead: 1, behind: 0 })
    api.gitPush.mockResolvedValue({ ok: true })
    await expect(syncOne('/a', false)).resolves.toEqual({ cwd: '/a', kind: 'ok', pulled: 2, pushed: 1 })
  })
  it('pula sem tocar no git: agente trabalhando ou mudança não salva; ignora pasta sem GitHub', async () => {
    api.gitState.mockResolvedValue(repo({ behind: 1 }))
    await expect(syncOne('/a', true)).resolves.toEqual({ cwd: '/a', kind: 'busy' })
    api.gitState.mockResolvedValue(repo({ changed: 3, behind: 1 }))
    await expect(syncOne('/a', false)).resolves.toEqual({ cwd: '/a', kind: 'dirty' })
    api.gitState.mockResolvedValue(repo({ hasOrigin: false }))
    await expect(syncOne('/a', false)).resolves.toBeNull()
    expect(api.gitPull).not.toHaveBeenCalled()
    expect(api.gitPush).not.toHaveBeenCalled()
  })
})

describe('GitSyncAll', () => {
  it('sincroniza todos os projetos e mostra o resumo', async () => {
    api.gitState.mockImplementation(async (cwd: string) =>
      cwd === '/p/um' ? repo({ behind: 1 }) : cwd === '/p/dois' ? repo({}) : repo({ changed: 1 }))
    api.gitPull.mockResolvedValue({ ok: true, ahead: 0, behind: 0 })
    render(<GitSyncAll projects={['/p/um', '/p/dois', '/p/tres']} busyFor={() => false} />)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sincronizar todos os projetos com o GitHub' })))
    expect(await screen.findByText('Sincronizado, com pendências')).toBeTruthy()
    expect(screen.getByText('1 baixada')).toBeTruthy()
    expect(screen.getByText('mudanças não salvas')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Resolver' })).toBeTruthy()
  })
})
