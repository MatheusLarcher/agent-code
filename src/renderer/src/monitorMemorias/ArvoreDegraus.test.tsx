// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { ArvoreDegraus } from './ArvoreDegraus'

const execucao = { pedido: 'oi', passos: [], enviadas: ['2D/vps.md'] } as unknown as ExecucaoMonitor

afterEach(() => { cleanup(); delete (window as unknown as { api?: unknown }).api })

describe('ArvoreDegraus: memória como no chat', () => {
  it('botão de pasta chama revealFile com a memória; o nome tem o balão do chat', async () => {
    const revealFile = vi.fn(async () => ({ ok: true, message: '' }))
    const memoryReadEntry = vi.fn(async () => ({ relPath: '2D/vps.md', title: 'VPS', hook: 'gancho', body: 'texto' }))
    ;(window as unknown as { api: unknown }).api = { revealFile, memoryReadEntry }
    const { container } = render(<ArvoreDegraus execucao={execucao} grafo={null} ate={99} />)
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar 2D/vps.md na pasta' }))
    await waitFor(() => expect(revealFile).toHaveBeenCalledWith({ mode: 'folder', memory: '2D/vps.md' }))
    expect(container.querySelector('.mm-arv-chip .chat-memory-name')).not.toBeNull()
  })

  it('sem revealFile (monitor no navegador): sem o botão', () => {
    ;(window as unknown as { api: unknown }).api = {}
    render(<ArvoreDegraus execucao={execucao} grafo={null} ate={99} />)
    expect(screen.queryByRole('button', { name: /na pasta/ })).toBeNull()
  })
})
