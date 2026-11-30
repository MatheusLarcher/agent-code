// @vitest-environment node
import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { CARACTERISTICAS, candidatasComCaracteristicas, chance, decidirComArvore, lerArvore, type ArvoreTreinada, type Vetor } from './arvore'
import { normalizarTermo } from './catalogo'
import { prepararBusca } from './preparar'

const ACERVO = path.resolve(__dirname, '../../../../scripts/medicoes/ambiente-memorias/memorias-ficticias')
const DIM = 256
async function embedFalso(textos: string[]): Promise<number[][]> {
  return textos.map((t) => {
    const v = new Array<number>(DIM).fill(0)
    for (const w of normalizarTermo(t).split(/[^a-z0-9]+/).filter((x) => x.length > 3)) {
      let h = 0
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0
      v[h % DIM] += 1
    }
    const n = Math.hypot(...v) || 1
    return v.map((x) => x / n)
  })
}

const vetor = (over: Partial<Vetor>): Vetor => ({ ...(Object.fromEntries(CARACTERISTICAS.map((c) => [c, 0])) as Vetor), ...over })

// Regra de brinquedo: entra se o sentido com o texto for alto; com sentido médio, dúvida.
const ARVORE: ArvoreTreinada = {
  versao: 1,
  alto: 0.7,
  baixo: 0.3,
  raiz: { c: 'cosTexto', limiar: 0.5, sim: { c: 'cosTexto', limiar: 0.3, sim: { p: 0.05 }, nao: { p: 0.45 } }, nao: { p: 0.9 } }
}

describe('árvore de decisão', () => {
  it('percorre a árvore pela regra x <= limiar', () => {
    expect(chance(ARVORE.raiz, vetor({ cosTexto: 0.8 }))).toBe(0.9)
    expect(chance(ARVORE.raiz, vetor({ cosTexto: 0.4 }))).toBe(0.45)
    expect(chance(ARVORE.raiz, vetor({ cosTexto: 0.1 }))).toBe(0.05)
  })

  it('decide entra / dúvida / fora, com teto', () => {
    const cands = [
      { id: 'a', f: vetor({ cosTexto: 0.9 }) },
      { id: 'b', f: vetor({ cosTexto: 0.4 }) },
      { id: 'c', f: vetor({ cosTexto: 0.1 }) },
      { id: 'd', f: vetor({ cosTexto: 0.95 }) }
    ]
    const d = decidirComArvore(ARVORE, cands, 1)
    expect(d.entram).toEqual(['a']) // empate em 0,9: ordem pelo id; teto 1
    expect(d.duvida).toEqual(['b'])
    expect(d.chances.c).toBe(0.05)
  })

  it('JSON inválido é recusado na fronteira (característica desconhecida, folha fora de 0–1)', () => {
    expect(() => lerArvore({ ...ARVORE, raiz: { c: 'inventada', limiar: 1, sim: { p: 0 }, nao: { p: 1 } } })).toThrow(/inventada/)
    expect(() => lerArvore({ ...ARVORE, raiz: { p: 2 } })).toThrow(/folha/)
    expect(lerArvore(JSON.parse(JSON.stringify(ARVORE))).alto).toBe(0.7)
  })

  it('características das candidatas no acervo de mentira: sem corte, todas com o vetor completo', async () => {
    const prep = await prepararBusca(ACERVO, { hoje: Date.parse('2026-11-27T12:00:00Z'), embed: embedFalso })
    const { candidatas } = await candidatasComCaracteristicas('qual o horário da padaria no sábado?', prep.ctx, { tema: null })
    expect(candidatas.length).toBeGreaterThan(5)
    expect(candidatas[0].id).toMatch(/padaria/)
    for (const c of candidatas) for (const k of CARACTERISTICAS) expect(Number.isFinite(c.f[k])).toBe(true)
    expect(candidatas[0].f.razaoTopo).toBe(1)
  })
})
