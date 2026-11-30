// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CARACTERISTICAS_ESCOLHA, chance, decidirComModelo, lerModeloEscolha, semContradicao, type CandidataComSinais, type ModeloEscolha } from './escolhaModelo'
import modeloDoApp from './modeloEscolha.json'
import type { ContextoBusca } from './busca'
import type { FichaMemoria } from './fichas'

const n = CARACTERISTICAS_ESCOLHA.length
// Só `rrf` pesa: chance = sigmoide(10 × (rrf − 0,5)).
const modelo: ModeloEscolha = {
  tipo: 'logistica', versao: 't', caracteristicas: [...CARACTERISTICAS_ESCOLHA],
  media: new Array(n).fill(0).map((_, i) => (i === 0 ? 0.5 : 0)), escala: new Array(n).fill(1),
  pesos: new Array(n).fill(0).map((_, i) => (i === 0 ? 10 : 0)), vies: 0, baixo: 0.3, alto: 0.8, max: 3
}
const cand = (id: string, rrf: number): CandidataComSinais =>
  ({ ficha: { id } as FichaMemoria, rrf, f: Object.fromEntries(CARACTERISTICAS_ESCOLHA.map((k) => [k, k === 'rrf' ? rrf : 0])) as CandidataComSinais['f'] })

describe('modelo de escolha (P63)', () => {
  it('o modelo que vai no app bate com as características do app', () => {
    expect(() => lerModeloEscolha(modeloDoApp)).not.toThrow()
    expect(() => lerModeloEscolha({ ...modeloDoApp, caracteristicas: ['outra'] })).toThrow(/incompatível/)
  })

  it('chance é a logística padronizada', () => {
    expect(chance(modelo, cand('a', 0.5).f)).toBeCloseTo(0.5)
    expect(chance(modelo, cand('a', 1).f)).toBeCloseTo(1 / (1 + Math.exp(-5)))
  })

  it('cascata: todas baixas → nenhuma; alguma no meio → dúvida; senão vai só as de certeza', () => {
    expect(decidirComModelo(modelo, [cand('a', 0.3), cand('b', 0.2)]).tipo).toBe('nenhuma')
    expect(decidirComModelo(modelo, [cand('a', 0.9), cand('b', 0.5)]).tipo).toBe('duvida')
    expect(decidirComModelo(modelo, [cand('a', 0.9), cand('b', 0.2), cand('c', 1)])).toMatchObject({ tipo: 'vai', ids: ['c', 'a'] })
  })

  it('duas que se contradizem não vão juntas: fica a mais nova', () => {
    const fichas = [
      { id: 'velha.md', modificadaEm: 1, criadaEm: 1 },
      { id: 'nova.md', modificadaEm: 2, criadaEm: 2 },
      { id: 'outra.md', modificadaEm: 0, criadaEm: 0 }
    ] as FichaMemoria[]
    const ctx = { fichas, grafos: { contradiz: (id: string) => (id === 'velha.md' ? ['nova.md'] : id === 'nova.md' ? ['velha.md'] : []) } } as unknown as ContextoBusca
    expect(semContradicao(['velha.md', 'outra.md', 'nova.md'], ctx)).toEqual(['outra.md', 'nova.md'])
    expect(semContradicao(['velha.md', 'outra.md'], ctx)).toEqual(['velha.md', 'outra.md'])
  })
})
