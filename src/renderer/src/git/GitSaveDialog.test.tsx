// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitPrepareSaveResult, GitRepoState } from '@shared/git'
import { GitSaveDialog } from './GitSaveDialog'
import { __resetGitStore } from './gitStatusStore'
import { __resetGithubStore } from '../github/githubStore'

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
  __resetGithubStore()
  __resetGitStore(async () => state)
  api = {
    gitPrepareSave: vi.fn(async () => prepared),
    gitSuggestMessage: vi.fn(async () => 'Mostra os sinais do git'),
    gitCommit: vi.fn(async () => ({ ok: true, commit: 'abc' })),
    githubStatus: vi.fn(async () => ({ configured: true, connected: false, autoAvailable: false })),
    githubLoginState: vi.fn(async () => ({ phase: 'idle' })),
    onGithubLoginChanged: vi.fn(() => () => undefined),
    githubLoginStart: vi.fn()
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
  it('convida a conectar quando o GitHub recusou o login da máquina', async () => {
    api.gitNetworkInfo = vi.fn(async () => ({ github: true, connected: false, canPush: false, hasOrigin: true, needsUpstream: false }))
    const { onClose } = open()
    const button = await screen.findByRole('button', { name: 'Conectar GitHub' })
    fireEvent.click(button)
    expect(onClose).toHaveBeenCalledOnce()
    expect(api.githubLoginStart).not.toHaveBeenCalled()
  })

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

  it('"Ver edições" abre ao lado; o nome do arquivo troca o que aparece e a caixinha só marca', async () => {
    localStorage.clear()
    api.gitWorkingDiff = vi.fn(async () => ({ ok: true, truncated: false, hunks: [] }))
    open()
    await screen.findByText('3 de 5 marcados', { exact: false })
    expect(screen.queryByRole('button', { name: /^Ver as edições de/, pressed: true })).toBeNull()
    expect(document.querySelector('.gb-diff')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver edições' }))
    expect(screen.getByRole('button', { name: 'Esconder edições' }).getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(api.gitWorkingDiff).toHaveBeenCalledWith('/p', 'src/a.ts'))
    fireEvent.click(screen.getByRole('button', { name: 'Ver as edições de src/b.ts' }))
    await waitFor(() => expect(api.gitWorkingDiff).toHaveBeenCalledWith('/p', 'src/b.ts'))
    expect(screen.getByRole('button', { name: 'Ver as edições de src/b.ts' }).getAttribute('aria-current')).toBe('true')
    const calls = api.gitWorkingDiff.mock.calls.length
    fireEvent.click(screen.getByRole('checkbox', { name: 'Incluir c.bin' }))
    expect((screen.getByRole('checkbox', { name: 'Incluir c.bin' }) as HTMLInputElement).checked).toBe(false)
    expect(api.gitWorkingDiff.mock.calls.length).toBe(calls)
    fireEvent.click(screen.getByRole('button', { name: 'Esconder edições' }))
    expect(document.querySelector('.gb-diff')).toBeNull()
    localStorage.clear()
  })

  it('sem folga na conta não chama o modelo', async () => {
    open({ allowLlm: false })
    await screen.findByText('3 de 5 marcados', { exact: false })
    expect(api.gitSuggestMessage).not.toHaveBeenCalled()
  })

  describe('conectado ao GitHub', () => {
    const net = { github: true, connected: true, canPush: true, hasOrigin: true, needsUpstream: false }
    beforeEach(() => { api.gitNetworkInfo = vi.fn(async () => net) })

    it('principal é "Salvar e enviar", com "Só salvar" ao lado, e manda só os marcados', async () => {
      api.gitSaveAndPush = vi.fn(async () => ({ ok: true, committed: true, commit: 'abc' }))
      const { onClose } = open()
      const send = await screen.findByRole('button', { name: /Salvar e enviar \(commit \+ push\)/ })
      expect(send.className).toContain('primary')
      expect(screen.getByRole('button', { name: /Só salvar \(commit\)/ }).className).not.toContain('primary')
      await act(async () => fireEvent.click(send))
      expect(api.gitSaveAndPush).toHaveBeenCalledWith({ cwd: '/p', files: ['src/a.ts', 'src/b.ts', 'c.bin'], message: prepared.message })
      expect(api.gitCommit).not.toHaveBeenCalled()
      expect(onClose).toHaveBeenCalled()
    })

    it('salvou mas o envio foi recusado: não oferece salvar de novo, diz o que falta e oferece baixar', async () => {
      api.gitSaveAndPush = vi.fn(async () => ({ ok: false, code: 'push-rejected', committed: true, commit: 'abc', ahead: 1, behind: 2 }))
      const { onClose, onAskAgent } = open()
      await act(async () => fireEvent.click(await screen.findByRole('button', { name: /Salvar e enviar/ })))
      expect(screen.getByRole('alert').textContent).toContain('Há atualizações no GitHub. Baixe (pull) antes de enviar.')
      expect(screen.getByText(/já ficaram salvas neste computador/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Salvar/ })).toBeNull()
      expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
      expect(screen.getByRole('button', { name: 'Baixar atualizações (pull)' })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Pedir para o agente resolver' }))
      expect(onClose).toHaveBeenCalled()
      expect(onAskAgent.mock.calls[0][1]).toMatch(/não faça outro commit/)
      expect(onAskAgent.mock.calls[0][1]).toMatch(/1 salvamento\(s\) aqui; 2 atualização\(ões\) no GitHub/)
    })

    it('sem conta o principal continua "Salvar (commit)"', async () => {
      api.gitNetworkInfo = vi.fn(async () => ({ ...net, connected: false }))
      open()
      await screen.findByText('3 de 5 marcados', { exact: false })
      expect(screen.getByRole('button', { name: /Salvar \(commit\)/ }).className).toContain('primary')
      expect(screen.queryByRole('button', { name: /Salvar e enviar/ })).toBeNull()
    })
  })
})
