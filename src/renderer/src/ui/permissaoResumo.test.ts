import { describe, expect, it } from 'vitest'
import { resumoPermissao } from './permissaoResumo'

const pedido = (toolName: string, input: unknown) => ({ id: 'p', toolName, input }) as Parameters<typeof resumoPermissao>[0]

describe('resumoPermissao', () => {
  it('só as ferramentas do 2Dev (mcp__2dev__*) ganham resumo', () => {
    expect(resumoPermissao(pedido('Bash', { 'Ação': 'x' }))).toBeNull()
    expect(resumoPermissao(pedido('mcp__cofre__cofre_time_ler', { 'Ação': 'x' }))).toBeNull()
    expect(resumoPermissao(pedido('mcp__pedidos__pedidos_responder', { 'Ação': 'x' }))).toBeNull()
    expect(resumoPermissao(pedido('2dev__pedidos_responder', { 'Ação': 'x' }))).toBeNull()
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', { 'Ação': 'x' }))).not.toBeNull()
  })

  it('input que não é objeto simples: sem resumo', () => {
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', null))).toBeNull()
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', 'texto'))).toBeNull()
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', ['a']))).toBeNull()
  })

  it('título vem de "Ação"; sem ela, um título genérico', () => {
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', { 'Ação': '  Responder pedido ' }))?.acao).toBe('Responder pedido')
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', {}))?.acao).toBe('Confirmar ação no 2Dev')
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', { 'Ação': '   ' }))?.acao).toBe('Confirmar ação no 2Dev')
    expect(resumoPermissao(pedido('mcp__2dev__pedidos_responder', { 'Ação': 7 }))?.acao).toBe('Confirmar ação no 2Dev')
  })

  it('campos: as demais chaves, na ordem, sem "Ação" e sem as de controle (__*)', () => {
    const r = resumoPermissao(
      pedido('mcp__2dev__cofre_gestao_revogar', { 'Ação': 'Revogar', Pessoa: 'Ana', __confirmacao: 'segurar', Credencial: 'DW', __id: '9' })
    )
    expect(r?.campos).toEqual([
      ['Pessoa', 'Ana'],
      ['Credencial', 'DW']
    ])
  })

  it('segurar só quando __confirmacao é "segurar"', () => {
    expect(resumoPermissao(pedido('mcp__2dev__x', { __confirmacao: 'segurar' }))?.segurar).toBe(true)
    expect(resumoPermissao(pedido('mcp__2dev__x', { __confirmacao: 'confirmar' }))?.segurar).toBe(false)
    expect(resumoPermissao(pedido('mcp__2dev__x', {}))?.segurar).toBe(false)
    expect(resumoPermissao(pedido('mcp__2dev__x', { __confirmacao: 'SEGURAR' }))?.segurar).toBe(false)
  })

  it('valor que não é texto aparece legível', () => {
    const r = resumoPermissao(pedido('mcp__2dev__x', { n: 3, b: true, o: { a: 1 }, z: null }))
    expect(r?.campos).toEqual([
      ['n', '3'],
      ['b', 'true'],
      ['o', '{"a":1}'],
      ['z', '']
    ])
  })
})
