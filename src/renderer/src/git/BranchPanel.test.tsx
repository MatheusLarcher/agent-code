// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UiProvider } from '../ui/UiProvider'
import { BranchPanel } from './BranchPanel'
import { loadOtherBranches } from './branchStore'

const cwd = 'C:\\projeto'
const branch = {
  name: 'homol', tip: 'abc', count: 1, behind: 2, added: 6, removed: 1, fileCount: 2, conflicts: [],
  commits: [{ hash: 'abc12345', author: 'Pessoa', when: '2026-12-03T21:55:00Z', subject: 'ajuste' }],
  files: [
    { path: 'src/a.ts', status: 'changed', added: 1, removed: 1, binary: false },
    { path: 'src/b.ts', status: 'new', added: 5, removed: 0, binary: false }
  ]
}
const gitBranchDiff = vi.fn(async () => ({
  ok: true, truncated: false,
  hunks: [{ head: '@@ -1 +1 @@', lines: [{ kind: 'add', before: null, after: 1, text: 'const novo = 1' }] }]
}))
const show = (): ReturnType<typeof render> =>
  render(<UiProvider><BranchPanel cwd={cwd} busy={false} onClose={() => {}} onAskAgent={() => {}} /></UiProvider>)

describe('BranchPanel', () => {
  beforeEach(async () => {
    localStorage.clear()
    gitBranchDiff.mockClear()
    ;(window as unknown as { api: unknown }).api = {
      gitBranches: async () => ({ current: 'main', branches: [branch], quiet: [] }),
      gitBranchDiff
    }
    await loadOtherBranches(cwd)
  })
  afterEach(cleanup)

  it('começa sem o código; clicar num arquivo abre e o app lembra', async () => {
    const first = show()
    expect(await screen.findByRole('button', { name: 'Mostrar código' })).toBeTruthy()
    expect(gitBranchDiff).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /b\.ts/ }))
    await waitFor(() => expect(gitBranchDiff).toHaveBeenCalledWith(cwd, 'homol', 'src/b.ts', undefined))
    expect(await screen.findByText('@@ -1 +1 @@')).toBeTruthy()
    first.unmount()
    show()
    expect(await screen.findByRole('button', { name: 'Esconder código' })).toBeTruthy()
  })

  it('com mais de uma branch sem conflito, o botão principal traz todas', async () => {
    const gitBringBranch = vi.fn(async () => ({ ok: true }))
    const api = (window as unknown as { api: Record<string, unknown> }).api
    api.gitBringBranch = gitBringBranch
    api.gitState = async () => ({ kind: 'not-repo' })
    api.gitBranches = async () => ({ current: 'main', branches: [branch, { ...branch, name: 'erick' }, { ...branch, name: 'briga', conflicts: ['a.ts'] }], quiet: [] })
    await loadOtherBranches(cwd)
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Trazer tudo para main' }))
    await waitFor(() => expect(gitBringBranch.mock.calls).toEqual([[cwd, 'homol'], [cwd, 'erick']]))
    expect(await screen.findByText('2 branches entraram na main. Falta enviar ao GitHub.')).toBeTruthy()
  })

  it('guarda a largura ajustada pelas alças', async () => {
    const first = show()
    const edge = (await screen.findAllByRole('separator', { name: 'Largura da janela' }))[1]
    fireEvent.keyDown(edge, { key: 'ArrowRight' })
    expect((screen.getByRole('dialog') as HTMLElement).style.width).toBe('600px')
    first.unmount()
    show()
    expect((await screen.findByRole('dialog') as HTMLElement).style.width).toBe('600px')
  })
})
