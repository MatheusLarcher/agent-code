// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitState } from '@shared/git'
import { GitSignals } from './GitSignals'
import { GitTopButtons } from './GitTopButtons'
import { __flushGitQueue, __resetGitStore, refreshGitState, refreshVisibleGitStates } from './gitStatusStore'
import { closeGitDialog, useGitDialog } from './gitDialogs'

const repo = (over: Partial<Extract<GitState, { kind: 'repo' }>> = {}): GitState => ({
  kind: 'repo', root: '/p', branch: 'main', detached: false, hasCommits: true, hasOrigin: true,
  upstream: 'origin/main', ahead: 0, behind: 0, changed: 0, ...over
})

async function settle(): Promise<void> {
  await act(async () => {
    await __flushGitQueue()
  })
}

afterEach(cleanup)

describe('GitSignals', () => {
  beforeEach(() => __resetGitStore(async () => repo({ changed: 3, ahead: 1 })))

  it('mostra ●3 ↑1, sem ↓ com zero, e os tooltips do app', async () => {
    render(<GitSignals cwd="/p" busy={false} open={false} />)
    await settle()
    const dirty = screen.getByRole('button', { name: /3 arquivos alterados ainda não salvos \(sem commit\)/ })
    expect(dirty.textContent).toBe('3')
    expect(dirty.getAttribute('data-tip')).toMatch(/^3 arquivos alterados ainda não salvos \(sem commit\)/)
    expect(dirty.hasAttribute('title')).toBe(false)
    expect(screen.getByRole('button', { name: /1 salvamento ainda não enviado \(push pendente\)/ }).textContent).toBe('1')
    expect(screen.queryByRole('button', { name: /para baixar/ })).toBeNull()
  })

  it('pasta sem git, git ausente e tudo em dia não mostram nada', async () => {
    for (const state of [{ kind: 'not-repo' }, { kind: 'missing-git' }, repo()] as GitState[]) {
      __resetGitStore(async () => state)
      const { container, unmount } = render(<GitSignals cwd="/p" busy={false} open={false} />)
      await settle()
      expect(container.innerHTML).toBe('')
      unmount()
    }
  })

  it('números atualizam depois de salvar (refresh)', async () => {
    let state = repo({ changed: 3 })
    __resetGitStore(async () => state)
    render(<GitSignals cwd="/p" busy={false} open={false} />)
    await settle()
    expect(screen.getByRole('button', { name: /3 arquivos/ })).toBeTruthy()
    state = repo({ changed: 0, ahead: 1 })
    refreshGitState('/p')
    await settle()
    expect(screen.queryByRole('button', { name: /arquivos alterados/ })).toBeNull()
    expect(screen.getByRole('button', { name: /1 salvamento/ })).toBeTruthy()
  })

  it('fim de turno e expandir pedem leitura nova', async () => {
    const fetcher = vi.fn(async () => repo({ changed: 1 }))
    __resetGitStore(fetcher)
    const view = render(<GitSignals cwd="/p" busy={true} open={false} />)
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(1)
    view.rerender(<GitSignals cwd="/p" busy={false} open={false} />)
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(2)
    view.rerender(<GitSignals cwd="/p" busy={false} open={true} />)
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('clicar no ● abre a janela de salvar do projeto', async () => {
    let dialog: unknown = null
    const Spy = (): null => {
      dialog = useGitDialog()
      return null
    }
    render(<><GitSignals cwd="/p" busy={false} open={false} /><Spy /></>)
    await settle()
    act(() => screen.getByRole('button', { name: /3 arquivos/ }).click())
    expect(dialog).toEqual({ kind: 'save', cwd: '/p' })
  })
})

describe('fila', () => {
  it('um projeto por vez, nunca todos juntos', async () => {
    let inFlight = 0
    let max = 0
    const fetcher = vi.fn(async () => {
      inFlight++
      max = Math.max(max, inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
      return repo()
    })
    __resetGitStore(fetcher)
    render(<>{['/a', '/b', '/c', '/d'].map((p) => <GitSignals key={p} cwd={p} busy={false} open={false} />)}</>)
    await settle()
    expect(fetcher).toHaveBeenCalledTimes(4)
    refreshVisibleGitStates()
    refreshVisibleGitStates() // repetido não duplica quem ainda espera na fila
    await settle()
    expect(max).toBe(1)
    // O 1º da 2ª leva já saiu da fila quando chega a repetição: ele lê de novo, os outros não.
    expect(fetcher).toHaveBeenCalledTimes(9)
  })
})

describe('GitTopButtons', () => {
  let dialogNow: unknown = null
  const Spy = (): null => { dialogNow = useGitDialog(); return null }
  const useGitDialogValue = (): unknown => dialogNow
  beforeEach(() => { closeGitDialog(); dialogNow = null })
  const setApi = (net: Record<string, boolean>): void => {
    ;(window as unknown as { api: unknown }).api = {
      gitState: async () => repo(),
      gitNetworkInfo: vi.fn(async () => ({ github: true, connected: false, canPush: false, hasOrigin: true, needsUpstream: false, ...net })),
      gitWatchVisible: vi.fn(async () => ({ ok: true })),
      onGitNetworkChanged: () => () => undefined
    }
  }
  afterEach(() => { delete (window as unknown as { api?: unknown }).api })

  it('GitHub sem conta: principal é "Salvar (commit)" e baixar diz que precisa conectar', async () => {
    setApi({})
    __resetGitStore(async () => repo({ changed: 2, behind: 1 }))
    render(<><GitSignals cwd="/p" busy={false} open={false} /><GitTopButtons cwd="/p" busy={false} /><Spy /></>)
    await settle()
    expect(screen.getByRole('button', { name: /Salvar \(commit\)/ }).hasAttribute('disabled')).toBe(false)
    const pull = screen.getByRole('button', { name: /Baixar \(pull\)/ })
    expect(pull.getAttribute('data-tip')).toMatch(/Conecte sua conta do GitHub/)
  })

  it('agente trabalhando: baixar fica desabilitado com o porquê', async () => {
    setApi({ connected: true })
    __resetGitStore(async () => repo({ behind: 2 }))
    render(<><GitSignals cwd="/p" busy open={false} /><GitTopButtons cwd="/p" busy /><Spy /></>)
    await settle()
    const pull = screen.getByRole('button', { name: /Baixar \(pull\)/ })
    expect(pull.hasAttribute('disabled')).toBe(true)
    expect(pull.getAttribute('data-tip')).toMatch(/Espere o agente terminar/)
    const down = screen.getByRole('button', { name: /para baixar/ })
    act(() => down.click())
    expect(useGitDialogValue()).toBeNull()
  })

  it('↓ abre baixar, ↑ abre enviar e sem mudanças o topo oferece "Enviar (push)"', async () => {
    setApi({ connected: true })
    __resetGitStore(async () => repo({ ahead: 2, behind: 1 }))
    render(<><GitSignals cwd="/p" busy={false} open={false} /><GitTopButtons cwd="/p" busy={false} /><Spy /></>)
    await settle()
    act(() => screen.getByRole('button', { name: /para baixar/ }).click())
    expect(useGitDialogValue()).toEqual({ kind: 'network', cwd: '/p', mode: 'pull' })
    act(() => screen.getByRole('button', { name: /salvamentos ainda não enviados/ }).click())
    expect(useGitDialogValue()).toEqual({ kind: 'network', cwd: '/p', mode: 'push' })
    expect(screen.getByRole('button', { name: /Enviar \(push\)/ }).getAttribute('data-tip')).toMatch(/Enviar 2 salvamentos/)
  })
})
