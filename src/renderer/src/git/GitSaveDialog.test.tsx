// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitPrepareSaveResult, GitRepoState } from '@shared/git'
import { GitSaveDialog } from './GitSaveDialog'
import { __resetGitStore } from './gitStatusStore'

vi.mock('../ui/UiProvider', () => ({ useUI: () => ({ notify: vi.fn(), confirm: vi.fn() }) }))

const state: GitRepoState = {
  kind: 'repo', root: '/p', branch: 'main', detached: false, hasCommits: true, hasOrigin: true,
  upstream: 'origin/main', ahead: 0, behind: 0, changed: 4
}
const prepared: GitPrepareSaveResult = {
  ok: true,
  state,
  truncated: false,
  message: 'Atualiza 3 arquivos: a.ts, b.ts e c.bin',
  files: [
    { path: 'src/a.ts', kind: 'modified', blocked: null, large: false, sizeBytes: 10 },
    { path: 'src/b.ts', kind: 'untracked', blocked: null, large: false, sizeBytes: 10 },
    { path: 'c.bin', kind: 'modified', blocked: null, large: true, sizeBytes: 60 * 1024 * 1024 },
    { path: '.env', kind: 'modified', blocked: 'secret-name', large: false, sizeBytes: null },
    { path: 'g.bin', kind: 'untracked', blocked: 'too-large', large: false, sizeBytes: 101 * 1024 * 1024 }
  ]
}

let api: Record<string, ReturnType<typeof vi.fn>>
beforeEach(() => {
  __resetGitStore(async () => state)
  api = {
    gitPrepareSave: vi.fn(async () => prepared),
    gitSuggestMessage: vi.fn(async () => 'Mostra os sinais do git'),
    gitCommit: vi.fn(async () => ({ ok: true, commit: 'abc' }))
  }
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(cleanup)

function open(props: Partial<Parameters<typeof GitSaveDialog>[0]> = {}): { onClose: ReturnType<typeof vi.fn>; onAskAgent: ReturnType<typeof vi.fn> } {
  const onClose = vi.fn()
  const onAskAgent = vi.fn()
  render(<GitSaveDialog cwd="/p" busy={false} allowLlm={false} onClose={onClose} onAskAgent={onAskAgent} {...props} />)
  return { onClose, onAskAgent }
}

describe('GitSaveDialog', () => {
  it('abre com os alterados marcados, barrados travados com o motivo e o aviso de arquivo grande', async () => {
    open()
    await screen.findByText('3 de 5 marcados', { exact: false })
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes).toHaveLength(3)
    expect(boxes.every((b) => b.checked)).toBe(true)
    expect(screen.getByText('Parece ter uma senha ou chave. Não vai para o GitHub.')).toBeTruthy()
    expect(screen.getByText('Arquivo grande demais para o GitHub (mais de 100 MB).')).toBeTruthy()
    expect(screen.getByText('Arquivo grande: deixa o projeto pesado.')).toBeTruthy()
    expect((screen.getByLabelText('Descrição do que foi feito') as HTMLTextAreaElement).value).toBe(prepared.message)
    expect(screen.getByRole('button', { name: /Salvar \(commit\)/ })).toBeTruthy()
  })

  it('salvar manda só os marcados', async () => {
    const { onClose } = open()
    await screen.findByText('3 de 5 marcados', { exact: false })
    fireEvent.click(screen.getAllByRole('checkbox')[1]) // desmarca src/b.ts
    expect((screen.getByLabelText('Descrição do que foi feito') as HTMLTextAreaElement).value).toBe('Atualiza 2 arquivos: a.ts e c.bin')
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Salvar \(commit\)/ })))
    expect(api.gitCommit).toHaveBeenCalledWith({ cwd: '/p', files: ['src/a.ts', 'c.bin'], message: 'Atualiza 2 arquivos: a.ts e c.bin' })
    expect(onClose).toHaveBeenCalled()
  })

  it('erro no commit fica na janela', async () => {
    api.gitCommit.mockResolvedValueOnce({ ok: false, error: 'Não deu para salvar.' })
    const { onClose } = open()
    await screen.findByText('3 de 5 marcados', { exact: false })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Salvar \(commit\)/ })))
    expect(screen.getByRole('alert').textContent).toContain('Não deu para salvar.')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('"Pedir para o agente conferir" fecha e manda o pedido sem valor', async () => {
    const { onClose, onAskAgent } = open()
    await screen.findByText('3 de 5 marcados', { exact: false })
    fireEvent.click(screen.getAllByRole('button', { name: 'Pedir para o agente conferir' })[0])
    expect(onClose).toHaveBeenCalled()
    expect(onAskAgent).toHaveBeenCalledWith('/p', expect.stringContaining('".env"'))
    expect(onAskAgent.mock.calls[0][1]).toMatch(/\.gitignore/)
    fireEvent.click(screen.getAllByRole('button', { name: 'Pedir para o agente conferir' })[1])
    expect(onAskAgent.mock.calls[1][1]).toMatch(/Git LFS/)
  })

  it('agente trabalhando: aviso com "Esperar terminar" e "Salvar mesmo assim"', async () => {
    const { onClose } = open({ busy: true })
    await screen.findByText('O agente ainda está trabalhando neste projeto.')
    fireEvent.click(screen.getByRole('button', { name: 'Esperar terminar' }))
    expect(onClose).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Salvar mesmo assim' })).toBeTruthy()
  })

  it('mensagem do modelo troca a determinística só se o usuário não digitou', async () => {
    open({ allowLlm: true })
    await waitFor(() => expect((screen.getByLabelText('Descrição do que foi feito') as HTMLTextAreaElement).value).toBe('Mostra os sinais do git'))
    cleanup()
    let resolve: (v: string) => void = () => undefined
    api.gitSuggestMessage.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    open({ allowLlm: true })
    const box = (await screen.findByLabelText('Descrição do que foi feito')) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: 'Minha descrição' } })
    await act(async () => resolve('Do modelo'))
    expect(box.value).toBe('Minha descrição')
  })

  it('sem folga na conta não chama o modelo', async () => {
    open({ allowLlm: false })
    await screen.findByText('3 de 5 marcados', { exact: false })
    expect(api.gitSuggestMessage).not.toHaveBeenCalled()
  })
})
