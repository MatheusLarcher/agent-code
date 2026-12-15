// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GitNetworkDialog } from './GitNetworkDialog'
import { __resetGitStore } from './gitStatusStore'

let api: Record<string, ReturnType<typeof vi.fn>>
beforeEach(() => {
  __resetGitStore(async () => ({ kind: 'not-repo' }))
  api = { gitPull: vi.fn(), gitPush: vi.fn(), gitState: vi.fn(async () => ({ kind: 'not-repo' })) }
  ;(window as unknown as { api: unknown }).api = api
})
afterEach(cleanup)

function open(mode: 'pull' | 'push', busy = false): { onClose: ReturnType<typeof vi.fn>; onAskAgent: ReturnType<typeof vi.fn> } {
  const onClose = vi.fn()
  const onAskAgent = vi.fn()
  render(<GitNetworkDialog cwd="/p" mode={mode} busy={busy} onClose={onClose} onAskAgent={onAskAgent} />)
  return { onClose, onAskAgent }
}

describe('GitNetworkDialog', () => {
  it('baixar com o agente trabalhando é recusado sem chamar o git', async () => {
    await act(async () => { open('pull', true) })
    expect(api.gitPull).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/O agente ainda está trabalhando/)
  })

  it('baixar recusado (tela E): nada muda, lista arquivos e números e pede ao agente', async () => {
    api.gitPull.mockResolvedValue({ ok: false, code: 'local-changes', files: ['src/a.ts', 'b\nx.md'], ahead: 0, behind: 3 })
    let handles!: ReturnType<typeof open>
    await act(async () => { handles = open('pull') })
    expect(screen.getByText(/Nada foi alterado ao tentar baixar/)).toBeTruthy()
    expect(screen.getByText('src/a.ts')).toBeTruthy()
    expect(screen.getByText(/0 salvamento\(s\) aqui; 3 atualização\(ões\) no GitHub/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Pedir para o agente resolver' }))
    const text = handles.onAskAgent.mock.calls[0][1] as string
    expect(handles.onClose).toHaveBeenCalled()
    expect(text).toContain('"src/a.ts"')
    expect(text).toContain('"b x.md"')
    expect(text).toMatch(/não force o envio/)
  })

  it('enviar recusado mostra a mensagem certa e oferece baixar', async () => {
    api.gitPush.mockResolvedValue({ ok: false, code: 'push-rejected', ahead: 1, behind: 1 })
    await act(async () => { open('push') })
    expect(api.gitPush).not.toHaveBeenCalled() // push só com clique
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enviar (push)' })))
    expect(api.gitPush).toHaveBeenCalledWith('/p')
    expect(screen.getByRole('alert').textContent).toBe('Há atualizações no GitHub. Baixe (pull) antes de enviar.')
    expect(screen.getByRole('button', { name: 'Baixar atualizações (pull)' })).toBeTruthy()
  })

  it('clicar fora durante o download fecha a janela e o download segue', async () => {
    let finish!: (r: unknown) => void
    api.gitPull.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    let handles!: ReturnType<typeof open>
    await act(async () => { handles = open('pull') })
    fireEvent.click(screen.getByRole('dialog').parentElement!)
    expect(handles.onClose).toHaveBeenCalled()
    expect(api.gitPull).toHaveBeenCalledTimes(1)
    await act(async () => { finish({ ok: true, ahead: 0, behind: 0 }) })
  })

  it('baixar com sucesso confirma e oferece fechar', async () => {
    api.gitPull.mockResolvedValue({ ok: true, ahead: 0, behind: 0 })
    await act(async () => { open('pull') })
    expect(screen.getByText('Atualizações baixadas.')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Fechar' })).toHaveLength(2)
  })
})
