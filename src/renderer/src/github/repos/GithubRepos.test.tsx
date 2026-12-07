// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GithubCloneProgress, GithubRepoView } from '@shared/githubRepos'
import { __resetGithubStore } from '../githubStore'
import { GithubReposHost } from './GithubReposHost'
import { __resetProjectOrigin, openGithubRepos, openProjectOrigin, pushedLabel } from './projectOrigin'

const notify = vi.fn()
vi.mock('../../ui/UiProvider', () => ({ useUI: () => ({ notify, confirm: vi.fn() }) }))

const repo = (n: number, over: Partial<GithubRepoView> = {}): GithubRepoView => ({
  fullName: `octocat/repo${n}`, name: `repo${n}`, owner: 'octocat', mine: true, private: false, pushedAt: null, local: false, ...over
})
let api: Record<string, ReturnType<typeof vi.fn>>
let progress: (p: GithubCloneProgress) => void
beforeEach(() => {
  __resetGithubStore(); __resetProjectOrigin(); notify.mockReset()
  api = {
    githubStatus: vi.fn(async () => ({ configured: true, connected: true, login: 'octocat', autoAvailable: false })),
    githubLoginState: vi.fn(async () => ({ phase: 'idle' })),
    onGithubLoginChanged: vi.fn(() => () => undefined),
    githubRepos: vi.fn(async (page: number) => page === 1
      ? { ok: true, repos: [repo(1, { private: true, local: true }), repo(2, { mine: false, owner: 'empresa', fullName: 'empresa/repo2' })], hasMore: true, root: '/home/u/AgentCode', clientId: 'Iv1.abc' }
      : { ok: true, repos: [repo(3, { name: 'site', fullName: 'octocat/site' })], hasMore: false, root: '/home/u/AgentCode', clientId: 'Iv1.abc' }),
    githubCloneRoot: vi.fn(async () => '/home/u/AgentCode'),
    githubPickCloneRoot: vi.fn(async () => null),
    githubClone: vi.fn(async () => ({ ok: true, path: '/home/u/AgentCode/repo1', existed: true })),
    githubCloneCancel: vi.fn(async () => undefined),
    onGithubCloneProgress: vi.fn((cb: (p: GithubCloneProgress) => void) => { progress = cb; return () => undefined })
  }
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(cleanup)

const mount = async (props: Partial<Parameters<typeof GithubReposHost>[0]> = {}) => {
  const onOpenFolder = vi.fn(), onPickFolder = vi.fn()
  await act(async () => { render(<GithubReposHost onOpenFolder={onOpenFolder} onPickFolder={onPickFolder} {...props} />) })
  return { onOpenFolder, onPickFolder }
}
const openList = async (): Promise<void> => { await act(async () => { openGithubRepos() }) }

describe('"+" de Projetos', () => {
  it('oferece as duas origens; pasta chama o seletor de sempre', async () => {
    const { onPickFolder } = await mount()
    act(() => openProjectOrigin({ left: 20, bottom: 40 }))
    expect(screen.getByRole('menuitem', { name: /Pasta desta máquina/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: /Pasta desta máquina/ }))
    expect(onPickFolder).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    act(() => openProjectOrigin())
    await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: /Projeto do GitHub \(repositório\)/ })))
    expect(screen.getByRole('dialog', { name: /Seus projetos do GitHub/ })).toBeTruthy()
  })
})

describe('Seus projetos do GitHub', () => {
  it('mostra selo, dono, "já está nesta máquina", aviso de empresa e pasta; carrega mais e busca', async () => {
    await mount(); await openList()
    expect(screen.getByText('privado')).toBeTruthy()
    expect(screen.getByText('de empresa')).toBeTruthy()
    expect(screen.getByText(/Já está nesta máquina/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver acesso no GitHub' }).getAttribute('href')).toBe('https://github.com/settings/connections/applications/Iv1.abc')
    expect(screen.getByText('/home/u/AgentCode')).toBeTruthy()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' })))
    expect(api.githubRepos).toHaveBeenLastCalledWith(2)
    expect(screen.getByText('site')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar projeto pelo nome' }), { target: { value: 'SIT' } })
    expect(screen.queryByText('repo1')).toBeNull()
    expect(screen.getByText('site')).toBeTruthy()
  })

  it('abrir copia (clona), mostra progresso com cancelar e abre como projeto', async () => {
    let finish!: (v: unknown) => void
    api.githubClone.mockImplementation(() => new Promise((r) => { finish = r }))
    const { onOpenFolder } = await mount(); await openList()
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Abrir' })[1]) })
    expect(api.githubClone).toHaveBeenCalledWith('empresa/repo2')
    act(() => progress({ fullName: 'empresa/repo2', percent: 62 }))
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('62')
    expect(screen.getByText(/62%/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(api.githubCloneCancel).toHaveBeenCalled()
    await act(async () => finish({ ok: true, path: '/home/u/AgentCode/repo2', existed: false }))
    expect(onOpenFolder).toHaveBeenCalledWith('/home/u/AgentCode/repo2')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(notify).toHaveBeenCalledWith('sucesso', 'Projeto repo2 copiado e aberto.')
  })

  it('cópia cancelada avisa; falha fica na linha', async () => {
    api.githubClone.mockResolvedValueOnce({ ok: false, reason: 'canceled' }).mockResolvedValueOnce({ ok: false, reason: 'invalid-name' })
    const { onOpenFolder } = await mount(); await openList()
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Abrir' })[0]))
    expect(notify).toHaveBeenCalledWith('aviso', 'Cópia cancelada. Nada ficou pela metade.')
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Abrir' })[0]))
    expect(screen.getByRole('alert').textContent).toMatch(/não pode virar uma pasta/)
    expect(onOpenFolder).not.toHaveBeenCalled()
  })

  it('vazia, erro com "Tentar de novo" e conta desconectada', async () => {
    api.githubRepos.mockResolvedValueOnce({ ok: true, repos: [], hasMore: false, root: '/r', clientId: '' })
    await mount(); await openList()
    expect(screen.getByText('Você ainda não tem projetos no GitHub.')).toBeTruthy()
    cleanup(); __resetProjectOrigin()
    api.githubRepos.mockResolvedValueOnce({ ok: false, reason: 'network' })
    await mount(); await openList()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' })))
    expect(screen.getByText('repo1')).toBeTruthy()
    cleanup(); __resetProjectOrigin(); __resetGithubStore()
    api.githubStatus.mockResolvedValue({ configured: true, connected: false, autoAvailable: false })
    await mount(); await openList()
    expect(screen.getByText(/Conecte sua conta do GitHub para ver seus projetos/)).toBeTruthy()
    expect(api.githubRepos).toHaveBeenCalledTimes(3)
  })

  it('data vira "mexido há…"', () => {
    const now = Date.parse('2026-12-04T12:00:00Z')
    expect(pushedLabel('2026-12-04T10:00:00Z', now)).toBe('mexido há 2 horas')
    expect(pushedLabel('2026-12-03T11:00:00Z', now)).toBe('mexido ontem')
    expect(pushedLabel(null, now)).toBe('')
  })
})
