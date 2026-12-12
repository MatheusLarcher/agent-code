// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildPoPedidoDigest, poPedidoRules, PO_PEDIDO_MAX_RULES } from './poPedidoPrompt'

describe('instrução do PO por pedido', () => {
  it('nenhuma combinação de regras passa de 3000 caracteres', () => {
    expect(PO_PEDIDO_MAX_RULES).toBe(3000)
    for (const fila of [false, true]) {
      for (const autorizacao of [false, true]) {
        expect(poPedidoRules({ fila, autorizacao }).length).toBeLessThanOrEqual(3000)
      }
    }
  })

  it('pede a linha PEDIDO com CONCLUIDO ou FALTA', () => {
    const r = poPedidoRules({ fila: false, autorizacao: false })
    expect(r).toMatch(/PEDIDO <id> \| <título> \| <resumo> \| CONCLUIDO/)
    expect(r).toMatch(/FALTA:/)
    expect(r).toMatch(/\| VOCÊ: <o que você precisa fazer>/)
    expect(r).not.toMatch(/SEGURAR|AUTORIZAR/)
  })

  it('manda reaproveitar o cartão aberto e concluir o que o turno resolveu', () => {
    const r = poPedidoRules({ fila: false, autorizacao: false })
    expect(r).toMatch(/CARTÕES ABERTOS/)
    expect(r).toMatch(/uma linha por cartão/)
    expect(r).not.toMatch(/Responda com UMA linha/)
    expect(r).toMatch(/\(outra conversa\), só CONCLUIDO/)
  })

  it('teste que sobra para o usuário não segura o cartão: conclui e abre o cartão do teste', () => {
    const r = poPedidoRules({ fila: false, autorizacao: false })
    expect(r).toMatch(/mesmo que ainda falte o usuário testar/)
    expect(r).toMatch(/PEDIDO NOVO \| Testar <o quê> em <cenário>/)
    // "testar" saiu da lista do que deixa o cartão esperando o usuário.
    expect(r).not.toMatch(/\(autorizar, decidir, testar/)
  })

  it('trecho da fila só entra com fila: true; o de autorização só com autorizacao: true', () => {
    expect(poPedidoRules({ fila: true, autorizacao: false })).toMatch(/SEGURAR/)
    expect(poPedidoRules({ fila: true, autorizacao: false })).toMatch(/ETAPA \[id\]/)
    expect(poPedidoRules({ fila: false, autorizacao: true })).toMatch(/AUTORIZAR \| commit\|commit\+push \| fila\|sempre/)
    expect(poPedidoRules({ fila: false, autorizacao: true })).toMatch(/REVOGAR/)
  })
})

describe('digest do pedido', () => {
  it('corta checklist em 20 itens de 120 e mensagem em 4000', () => {
    const checklist = Array.from({ length: 50 }, (_, i) => ({ id: String(i), texto: 'x'.repeat(300), status: 'pending' as const }))
    const d = buildPoPedidoDigest({
      userText: 'm'.repeat(10_000),
      cartao: { id: 'bi-1', titulo: 'Tela', checklist },
      arquivos: [],
      reply: null
    })
    expect(d).not.toMatch(/m{4001}/)
    expect(d).toMatch(/m{4000}/)
    expect(d.match(/^\s+\[ \] /gm)).toHaveLength(20)
    expect(d).toMatch(/\+ 30 passos/)
    expect(d).not.toMatch(/x{121}/)
  })

  it('corta o fim da resposta em 4000 e mantém o FIM', () => {
    const d = buildPoPedidoDigest({ userText: 'oi', cartao: null, arquivos: [], reply: `${'a'.repeat(9000)}FIM` })
    expect(d).toMatch(/a{3997}FIM/)
    expect(d).not.toMatch(/a{4000}/)
  })

  it('digest sem cartão pede PEDIDO NOVO', () => {
    expect(buildPoPedidoDigest({ userText: 'oi', cartao: null, arquivos: [], reply: null })).toMatch(/PEDIDO NOVO/)
  })

  it('lista os arquivos alterados (até 30)', () => {
    const arquivos = Array.from({ length: 40 }, (_, i) => ` M src/a${i}.ts`)
    const d = buildPoPedidoDigest({ userText: 'oi', cartao: null, arquivos, reply: null })
    expect(d).toMatch(/src\/a29\.ts/)
    expect(d).not.toMatch(/src\/a30\.ts/)
  })

  it('lista os cartões abertos com o que falta e o que espera o usuário', () => {
    const d = buildPoPedidoDigest({
      userText: 'pode fazer', cartao: null, arquivos: [], reply: 'feito',
      abertos: [
        { id: 'bi-po-1', titulo: 'Atualizar o port', falta: 'depende de fechar o jogo', voce: 'Fechar o jogo' },
        { id: 'bi-po-2', titulo: 'T'.repeat(300), falta: null, voce: null, outraConversa: true }
      ]
    })
    expect(d).toMatch(/^CARTÕES ABERTOS:$/m)
    expect(d).toMatch(/^ {2}bi-po-1 — Atualizar o port — falta: depende de fechar o jogo — espera você: Fechar o jogo$/m)
    expect(d).toMatch(/^ {2}bi-po-2 \(outra conversa\) — T{119}…$/m)
    // Os abertos vêm antes da resposta, que fecha o digest.
    expect(d.indexOf('CARTÕES ABERTOS:')).toBeLessThan(d.indexOf('FIM DA RESPOSTA DO AGENTE:'))
  })

  it('sem cartão aberto a seção some', () => {
    expect(buildPoPedidoDigest({ userText: 'oi', cartao: null, arquivos: [], reply: null })).not.toMatch(/CARTÕES ABERTOS/)
    expect(buildPoPedidoDigest({ userText: 'oi', cartao: null, arquivos: [], reply: null, abertos: [] })).not.toMatch(/CARTÕES ABERTOS/)
  })
})
