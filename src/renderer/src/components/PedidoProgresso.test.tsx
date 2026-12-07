import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { BoardChecklistItem } from '../../../shared/ipc'
import { acaoDoCartao, PedidoAnel, PedidoDetalhe, PedidoProgresso } from './PedidoProgresso'

const p = (id: string, texto: string, status: BoardChecklistItem['status']): BoardChecklistItem => ({ id, texto, status })
const cinco = [
  p('1', 'Criar o formulário', 'completed'),
  p('2', 'Validar e-mail e senha', 'completed'),
  p('3', 'Guardar a sessão', 'completed'),
  p('4', 'Mensagem de erro amigável', 'in_progress'),
  p('5', 'Testar no celular', 'pending')
]

describe('PedidoProgresso', () => {
  it('anel mostra 3/5 e tem rótulo acessível "3 de 5 passos"', () => {
    render(<PedidoAnel checklist={cinco} status="in_progress" />)
    expect(screen.getByRole('img', { name: '3 de 5 passos' }).textContent).toBe('3/5')
  })

  it('mostra "Agora: <passo em andamento>", esconde os concluídos e mostra "+ N concluídos"', () => {
    render(<PedidoProgresso checklist={cinco} status="in_progress" falta={null} />)
    expect(screen.getByText('Agora: Mensagem de erro amigável')).toBeTruthy()
    expect(screen.getByText('Testar no celular')).toBeTruthy()
    expect(screen.queryByText('Criar o formulário')).toBeNull()
    expect(screen.getByText('+ 3 concluídos')).toBeTruthy()
  })

  it('mais de 3 pendentes mostra "+ N" e não lista todos', () => {
    const muitos = Array.from({ length: 7 }, (_, i) => p(String(i), `Passo ${i}`, 'pending'))
    render(<PedidoProgresso checklist={muitos} status="pending" falta={null} />)
    expect(screen.getByText('Passo 2')).toBeTruthy()
    expect(screen.queryByText('Passo 3')).toBeNull()
    expect(screen.getByText('+ 4 passos')).toBeTruthy()
  })

  it('concluído mostra ✓ e "N passos · concluído"', () => {
    const feitos = cinco.map((i) => ({ ...i, status: 'completed' as const }))
    render(<><PedidoAnel checklist={feitos} status="completed" /><PedidoProgresso checklist={feitos} status="completed" falta={null} /></>)
    expect(screen.getByRole('img', { name: '5 de 5 passos' }).textContent).toBe('✓')
    expect(screen.getByText('5 passos · concluído')).toBeTruthy()
  })

  it('a fazer mostra "Falta: <motivo>"', () => {
    render(<PedidoProgresso checklist={cinco} status="pending" falta="configurar o domínio" />)
    expect(screen.getByText('Falta: configurar o domínio')).toBeTruthy()
  })
})

describe('PedidoDetalhe', () => {
  it('detalhe mostra o checklist completo e "Usou: 2 memórias · frontend-design"', () => {
    render(<PedidoDetalhe checklist={cinco} usou={{ memorias: ['a.md', 'b.md'], skills: ['frontend-design'] }} />)
    expect(screen.getByText('Criar o formulário')).toBeTruthy()
    expect(screen.getByText('Testar no celular')).toBeTruthy()
    expect(screen.getByText('Usou: 2 memórias · frontend-design')).toBeTruthy()
  })

  it('sem uso, sem a linha "Usou"', () => {
    render(<PedidoDetalhe checklist={cinco} usou={null} />)
    expect(screen.queryByText(/^Usou:/)).toBeNull()
  })
})

describe('acaoDoCartao', () => {
  const base = { poUserAction: null, poReason: null, poStatus: null, sourceStatus: 'pending' } as const
  it('com ação do usuário: "Você precisa"', () => {
    expect(acaoDoCartao({ ...base, poUserAction: 'Autorizar o deploy' }, 'pending')).toEqual({ tipo: 'voce', texto: 'Autorizar o deploy' })
  })
  it('a fazer com motivo do PO: "Falta"', () => {
    expect(acaoDoCartao({ ...base, poReason: 'testar no celular' }, 'pending')).toEqual({ tipo: 'falta', texto: 'testar no celular' })
  })
  it('motivo de fim de turno mostra só a justificativa', () => {
    expect(acaoDoCartao({ ...base, poReason: 'o turno terminou sem concluir esta tarefa — esperando o layout' }, 'pending')).toEqual({ tipo: 'falta', texto: 'esperando o layout' })
  })
  it('concluído ou sem motivo: nada', () => {
    expect(acaoDoCartao({ ...base, poReason: 'entregue' }, 'completed')).toBeNull()
    expect(acaoDoCartao(base, 'pending')).toBeNull()
  })
})
