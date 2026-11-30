// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { monitorMemorias } from './monitor'
import { lerRegistroTeste } from './monitorRegistro'

describe('monitor de memórias (D73)', () => {
  it('avisa a cada passo e guarda o histórico', () => {
    const ouvinte = vi.fn()
    const parar = monitorMemorias.ouvir(ouvinte)
    const id = monitorMemorias.iniciar('qual a taxa do brotAi?', 'mensagem', true)
    monitorMemorias.passo(id, { etapa: 'tema', ms: 3, dados: { tema: 'brotai' } })
    monitorMemorias.atualizar(id, { estado: 'pronto', enviadas: ['brotai/brotai-precos.md'], msTotal: 9 })
    parar()
    monitorMemorias.passo(id, { etapa: 'decisao', ms: 10, dados: {} })
    expect(ouvinte).toHaveBeenCalledTimes(3)
    expect(ouvinte.mock.calls[2][0]).toMatchObject({ id, estado: 'pronto', enviadas: ['brotai/brotai-precos.md'] })
    const h = monitorMemorias.historico().find((e) => e.id === id)!
    expect(h.passos.map((p) => p.etapa)).toEqual(['tema', 'decisao'])
  })

  it('um ouvinte com defeito não derruba os outros', () => {
    const bom = vi.fn()
    const p1 = monitorMemorias.ouvir(() => { throw new Error('x') })
    const p2 = monitorMemorias.ouvir(bom)
    monitorMemorias.iniciar('oi', 'mensagem', false)
    p1(); p2()
    expect(bom).toHaveBeenCalledTimes(1)
  })
})

describe('registro de teste → execuções', () => {
  it('lê o formato do medir-descida e marca a resposta certa', () => {
    const r = lerRegistroTeste(JSON.stringify([{ id: 'p1', pedido: 'pode parar', esperadas: [], tema: 'agent-code', temaPor: 'busca', parouEm: null, injetar: [], duvida: ['a.md'], precisaIA: true, msTotal: 12, passos: [{ etapa: 'tema', ms: 2, dados: { tema: 'agent-code' } }] }]))
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ origem: 'teste', pedido: 'pode parar', esperadas: [], enviadas: null, arvore: { precisaIA: true, duvida: ['a.md'] } })
  })
  it('recusa o que não é lista e ignora itens estranhos', () => {
    expect(() => lerRegistroTeste('{}')).toThrow(/lista/)
    expect(() => lerRegistroTeste('não é json')).toThrow(/JSON/)
    expect(lerRegistroTeste(JSON.stringify([null, 3, { pedido: 'x' }]))).toHaveLength(1)
  })
})

describe('histórico em disco', () => {
  it('grava a execução terminada e recarrega depois', async () => {
    const { mkdtempSync, readFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { gravarHistoricoEm } = await import('./monitor')
    const arq = join(mkdtempSync(join(tmpdir(), 'monitor-')), 'h.jsonl')
    gravarHistoricoEm(arq)
    const id = monitorMemorias.iniciar('senha: hunter2 qual o tema?', 'mensagem', false)
    monitorMemorias.atualizar(id, { estado: 'pronto', enviadas: [] })
    const linha = JSON.parse(readFileSync(arq, 'utf8').trim().split('\n').at(-1)!)
    expect(linha.id).toBe(id)
    expect(linha.estado).toBe('pronto')
  })

  it('as buscas de uma conversa vêm do disco inteiro, não só das últimas 100 do app', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { gravarHistoricoEm } = await import('./monitor')
    const arq = join(mkdtempSync(join(tmpdir(), 'monitor-')), 'h.jsonl')
    const linha = (id: string, convId: string, em: string): string => JSON.stringify({ id, em, origem: 'mensagem', convId, pedido: 'p', temConversa: true, estado: 'pronto', passos: [] })
    writeFileSync(`${arq}.1`, `${linha('velha', 'conv-a', '2026-11-01T00:00:00.000Z')}\n${linha('outra', 'conv-b', '2026-11-01T00:00:00.000Z')}\n`)
    writeFileSync(arq, `${linha('nova', 'conv-a', '2026-11-30T00:00:00.000Z')}\n{quebrada\n`)
    gravarHistoricoEm(arq)
    expect(monitorMemorias.historicoDaConversa('conv-a').map((e) => e.id)).toEqual(['velha', 'nova'])
  })
})
