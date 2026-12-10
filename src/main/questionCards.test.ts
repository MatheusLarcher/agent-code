import { describe, expect, it, vi } from 'vitest'
import type { AskQuestion, ChatEvent } from '../shared/ipc'
import {
  QuestionCards,
  RESPOSTA_LIVRE_PREFIXO,
  abrirPerguntaLivre,
  entregarResposta,
  isPerguntaLivre,
  limparRespostas,
  responderPerguntaLivre
} from './questionCards'

const qs: AskQuestion[] = [{ header: 'Banco', question: 'Qual banco usar?', multiSelect: false, options: [{ label: 'Postgres', description: '' }] }]

describe('QuestionCards — o cartão da pergunta que trava', () => {
  it('abre com prazo e origem, renova o prazo, fecha com a resposta e some', () => {
    const out: ChatEvent[] = []
    const cards = new QuestionCards((e) => out.push(e))
    cards.ask('p1', qs, { deadline: 1000, agentId: 'a1', agentLabel: 'executor' })
    cards.renew('p1', 5000)
    cards.close('p1', 'respondida', [{ header: 'Banco', question: 'Qual banco usar?', selected: ['Postgres'] }])
    expect(out).toEqual([
      { kind: 'question', id: 'p1', questions: qs, estado: 'aberta', deadline: 1000, agentId: 'a1', agentLabel: 'executor' },
      { kind: 'question', id: 'p1', questions: qs, estado: 'aberta', deadline: 5000, agentId: 'a1', agentLabel: 'executor' },
      {
        kind: 'question', id: 'p1', questions: qs, estado: 'respondida', deadline: 5000, agentId: 'a1', agentLabel: 'executor',
        answers: [{ header: 'Banco', question: 'Qual banco usar?', selected: ['Postgres'] }]
      }
    ])
    // Já fechado (ou permissão comum): nada sai.
    cards.close('p1', 'sem-resposta')
    cards.renew('p1', 9000)
    cards.close('permissao-bash', 'sem-resposta')
    expect(out).toHaveLength(3)
  })

  it('renovar sem prazo (null) tira o deadline; Parar fecha sem resposta', () => {
    const out: ChatEvent[] = []
    const cards = new QuestionCards((e) => out.push(e))
    cards.ask('p2', qs, { deadline: 1000 })
    cards.renew('p2', null)
    cards.close('p2', 'sem-resposta')
    expect(out[1]).not.toHaveProperty('deadline')
    expect(out[2]).toMatchObject({ estado: 'sem-resposta' })
  })
})

describe('pergunta livre (app_perguntar)', () => {
  it('abre com o prefixo livre-, sem prazo', () => {
    const card = abrirPerguntaLivre(qs)
    expect(isPerguntaLivre(card.id)).toBe(true)
    expect(isPerguntaLivre('p1')).toBe(false)
    expect(isPerguntaLivre(undefined)).toBe(false)
    expect(card).toMatchObject({ kind: 'question', estado: 'aberta', livre: true, questions: qs })
    expect(card).not.toHaveProperty('deadline')
  })

  it('respondida: o cartão fecha com a resposta e o agente recebe o texto', () => {
    const r = responderPerguntaLivre({ id: 'livre-1', behavior: 'allow', answers: [{ header: 'Banco', question: 'Qual banco usar?', selected: ['Postgres'] }] })
    expect(r.evento).toMatchObject({ id: 'livre-1', estado: 'respondida', livre: true, questions: [] })
    expect(r.texto).toContain(RESPOSTA_LIVRE_PREFIXO)
    expect(r.texto).toContain('- Qual banco usar?: Postgres')
  })

  it('dispensada (ou resposta vazia) fecha o cartão e não acorda ninguém — sem resposta nunca vira "sim"', () => {
    expect(responderPerguntaLivre({ id: 'livre-1', behavior: 'deny' })).toMatchObject({ evento: { estado: 'dispensada' }, texto: null })
    expect(responderPerguntaLivre({ id: 'livre-1', behavior: 'allow', answers: [{ header: 'h', question: 'q', selected: [] }] }).texto).toBeNull()
    expect(responderPerguntaLivre({ id: 'livre-1', behavior: 'allow' }).texto).toBeNull()
  })

  it('valida as respostas que chegam da tela ou do celular', () => {
    expect(limparRespostas('x')).toEqual([])
    expect(limparRespostas([null, 3, { header: 1, question: 'q', selected: ['a', 2, '  ', 'b'] }])).toEqual([{ header: '', question: 'q', selected: ['a', 'b'] }])
    expect(limparRespostas([{ question: 'x'.repeat(5000), selected: [] }])[0].question).toHaveLength(2000)
  })
})

describe('entregarResposta — a resposta da pergunta livre chega ao agente', () => {
  it('com turno rodando, entra no turno (não acorda)', () => {
    const injetar = vi.fn(() => true)
    const acordar = vi.fn()
    expect(entregarResposta({ injetar, acordar }, 'c1', 'resposta')).toBe('turno')
    expect(injetar).toHaveBeenCalledWith('c1', 'resposta')
    expect(acordar).not.toHaveBeenCalled()
  })

  it('com o agente parado, acorda a conversa com a resposta', () => {
    const injetar = vi.fn(() => false)
    const acordar = vi.fn()
    expect(entregarResposta({ injetar, acordar }, 'c1', 'resposta')).toBe('acordou')
    expect(acordar).toHaveBeenCalledWith('c1', 'resposta')
  })
})
