// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let raiz = ''
afterEach(() => {
  if (raiz) rmSync(raiz, { recursive: true, force: true })
  vi.resetModules()
})

describe('registro de decisões', () => {
  it('desligado até configurar; depois, uma linha por evento no arquivo do dia, com esquema e versão', async () => {
    const r = await import('./registroDecisoes')
    expect(r.registrarDecisao({ tipo: 'turno.resultado', dados: { ok: true } })).toBe('')
    raiz = mkdtempSync(join(tmpdir(), 'decisoes-'))
    r.configurarRegistroDecisoes(raiz, '0.1.212')
    const agora = Date.UTC(2026, 11, 1, 15)
    const id = r.registrarDecisao({ tipo: 'memoria.escolha', convId: 'c1', turnoId: 't1', modelo: 'modeloEscolha x', dados: { caminho: 'arvore', enviadas: ['a.md'] } }, agora)
    r.registrarDecisao({ tipo: 'rotulo.reacao', convId: 'c1', turnoId: 't1', dados: { reacao: 'positiva' } }, agora)
    const linhas = readFileSync(join(raiz, '2026-12-01.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(linhas).toHaveLength(2)
    expect(linhas[0]).toMatchObject({ v: 1, id, app: '0.1.212', tipo: 'memoria.escolha', turnoId: 't1', dados: { caminho: 'arvore' } })
    expect(linhas[1]).toMatchObject({ tipo: 'rotulo.reacao', turnoId: 't1' })
  })

  it('apaga os arquivos com mais de 180 dias', async () => {
    const r = await import('./registroDecisoes')
    raiz = mkdtempSync(join(tmpdir(), 'decisoes-'))
    mkdirSync(raiz, { recursive: true })
    writeFileSync(join(raiz, '2026-01-01.jsonl'), '{}\n')
    writeFileSync(join(raiz, '2026-11-01.jsonl'), '{}\n')
    r.configurarRegistroDecisoes(raiz, 'x')
    r.registrarDecisao({ tipo: 'turno.resultado', dados: {} }, Date.UTC(2026, 11, 1))
    expect(existsSync(join(raiz, '2026-01-01.jsonl'))).toBe(false)
    expect(existsSync(join(raiz, '2026-11-01.jsonl'))).toBe(true)
  })

  it('reação do usuário: positiva, negativa ou neutra', async () => {
    const { reacaoDe } = await import('./registroDecisoes')
    expect(reacaoDe('Perfeito, gostei')).toBe('positiva')
    expect(reacaoDe('não era isso, desfaz')).toBe('negativa')
    expect(reacaoDe('agora faz a tela de cadastro')).toBe('neutra')
    expect(reacaoDe('show, mas não funcionou o botão')).toBe('neutra')
  })
})
