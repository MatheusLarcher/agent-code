import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PermissionModal } from './PermissionModal'

afterEach(cleanup)

describe('PermissionModal — quem pede', () => {
  it('pedido do agente principal x de um agente do time', () => {
    render(<PermissionModal request={{ id: '1', toolName: 'Bash', input: {} }} onRespond={() => undefined} />)
    expect(screen.getByText(/O agente quer executar/)).toBeTruthy()
    cleanup()
    render(<PermissionModal request={{ id: '2', toolName: 'Bash', input: {}, agentId: 'sub-1' }} onRespond={() => undefined} />)
    expect(screen.getByText(/Um agente do time quer executar/)).toBeTruthy()
  })
})

describe('PermissionModal — cartão de confirmação do 2Dev', () => {
  it('segurar: título da ação, campos sem as chaves de controle, botão de segurar e nada de "Sempre permitir"', () => {
    const onRespond = vi.fn()
    const { container } = render(
      <PermissionModal
        request={{
          id: '3',
          toolName: 'mcp__2dev__cofre_gestao_revogar',
          input: { 'Ação': 'Revogar acesso', Pessoa: 'Ana Souza', Credencial: 'Banco DW', __confirmacao: 'segurar' }
        }}
        onRespond={onRespond}
      />
    )
    expect(screen.getByRole('heading', { name: 'Revogar acesso?' })).toBeTruthy()
    expect(container.querySelector('dl.permission-resumo')).toBeTruthy()
    expect(screen.getByText('Pessoa')).toBeTruthy()
    expect(screen.getByText('Ana Souza')).toBeTruthy()
    expect(screen.getByText('Banco DW')).toBeTruthy()
    expect(container.textContent).not.toContain('__confirmacao')
    expect(container.querySelector('pre')).toBeNull()
    const segurar = screen.getByRole('button', { name: /Segure para confirmar/ })
    expect(document.activeElement).toBe(segurar)
    expect(screen.queryByText('Sempre permitir')).toBeNull()
    expect(screen.queryByText('Permitir uma vez')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    // Um clique no botão de segurar não confirma.
    fireEvent.click(segurar)
    expect(onRespond).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Recusar' }))
    expect(onRespond).toHaveBeenCalledWith('deny', false)
  })

  it('confirmar: um só botão "Confirmar" que permite uma vez; "Recusar" nega', () => {
    const onRespond = vi.fn()
    render(
      <PermissionModal
        request={{
          id: '4',
          toolName: 'mcp__2dev__pedidos_responder',
          input: { 'Ação': 'Responder pedido', Pedido: '#42 Acesso ao DW', Resposta: 'Liberado até sexta.', __confirmacao: 'confirmar' }
        }}
        onRespond={onRespond}
      />
    )
    expect(screen.getByRole('heading', { name: 'Responder pedido?' })).toBeTruthy()
    expect(screen.getByText('Liberado até sexta.')).toBeTruthy()
    expect(screen.queryByText('Sempre permitir')).toBeNull()
    expect(screen.queryByText('Permitir uma vez')).toBeNull()
    expect(screen.queryByRole('button', { name: /Segure para confirmar/ })).toBeNull()
    const confirmar = screen.getByRole('button', { name: 'Confirmar' })
    expect(document.activeElement).toBe(confirmar)
    fireEvent.click(confirmar)
    expect(onRespond).toHaveBeenLastCalledWith('allow', false)
    fireEvent.click(screen.getByRole('button', { name: 'Recusar' }))
    expect(onRespond).toHaveBeenLastCalledWith('deny', false)
  })

  it('sem resumo (outra ferramenta): continua com Negar, Permitir uma vez e Sempre permitir', () => {
    const onRespond = vi.fn()
    render(<PermissionModal request={{ id: '5', toolName: 'Bash', input: { command: 'ls' } }} onRespond={onRespond} />)
    expect(screen.getByRole('heading', { name: 'Permitir ferramenta' })).toBeTruthy()
    expect(screen.getByText(/"command": "ls"/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Recusar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sempre permitir' }))
    expect(onRespond).toHaveBeenLastCalledWith('allow', true)
    fireEvent.click(screen.getByRole('button', { name: 'Permitir uma vez' }))
    expect(onRespond).toHaveBeenLastCalledWith('allow', false)
    fireEvent.click(screen.getByRole('button', { name: 'Negar' }))
    expect(onRespond).toHaveBeenLastCalledWith('deny', false)
  })

  it('MCP de outro servidor (não 2dev) não ganha o cartão de resumo', () => {
    render(
      <PermissionModal
        request={{ id: '6', toolName: 'mcp__cofre__cofre_time_ler', input: { 'Ação': 'x', __confirmacao: 'segurar' } }}
        onRespond={() => undefined}
      />
    )
    expect(screen.getByRole('heading', { name: 'Permitir ferramenta' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sempre permitir' })).toBeTruthy()
  })
})
