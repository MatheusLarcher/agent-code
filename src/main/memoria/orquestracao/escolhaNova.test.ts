// @vitest-environment node
// Escolha nova (D62) sobre o acervo de MENTIRA, com sentido de mentira (palavras em comum) e o
// Haiku falso: nada baixa modelo nem gasta token.
import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { buscaPreparada, lerResposta, montarPergunta, ordenarCandidatas, selectMemoriesWithBuscaNova, semMarcasDeAnexo, USO_RELIDO_MS, versaoDoUso } from './escolhaNova'
import type { ContextoBusca } from './busca'
import type { BuscaPreparada } from './preparar'
import { normalizarTermo } from './catalogo'
import { prepararBusca } from './preparar'
import type { MemoryQuery } from '../../memorySelectionHaiku'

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
const preparar = async () => (await prepararBusca(ACERVO, { hoje: Date.parse('2026-11-28T12:00:00Z'), embed: embedFalso })).ctx
const haikuDiz = (texto: string): MemoryQuery =>
  async function* () {
    yield { type: 'assistant', message: { content: [{ type: 'text', text: texto }] } }
  }

describe('escolha nova: candidatas', () => {
  it('pedido claro: a memória do assunto vem primeiro, sem as `sempre`', async () => {
    const ctx = await preparar()
    const c = await ordenarCandidatas('qual o preço do cardápio da padaria?', '', ctx)
    expect(c[0].id).toBe('padaria/cardapio-precos.md')
    expect(c.length).toBeLessThanOrEqual(8)
    expect(c.some((f) => f.sempre)).toBe(false)
  })

  it('pedido curto: o assunto da conversa decide', async () => {
    const ctx = await preparar()
    const c = await ordenarCandidatas('e agora, como fica?', 'vamos configurar o banco postgres do app da horta', ctx)
    // O acervo tem duas sobre o banco da horta (uma repetida de propósito): qualquer uma serve.
    expect(['horta/banco-postgres.md', 'projetos/horta-facil-banco.md']).toContain(c[0].id)
  })
})

describe('escolha nova: resposta do Haiku', () => {
  const ok = new Set(['a.md', 'b.md'])
  it('só ids das candidatas; JSON ausente = não decidiu', () => {
    expect(lerResposta('{"usar": ["a.md", "inventada.md"]}', ok)).toEqual(['a.md'])
    expect(lerResposta('{"usar": []}', ok)).toEqual([])
    expect(lerResposta('não sei', ok)).toBeNull()
  })
  it('a pergunta leva conversa, mensagem e candidatas', async () => {
    const ctx = await preparar()
    const p = montarPergunta('oi', '', ctx.fichas.slice(0, 1))
    expect(p).toContain('INCLUA a memória quando a mensagem (ou o trabalho em andamento na conversa) é sobre o assunto dela')
    expect(p).toContain('(início da conversa)')
    expect(p).toContain(`[${ctx.fichas[0].id}]`)
  })
})

describe('escolha nova: decisão e volta ao Sonnet', () => {
  const sonnet = vi.fn(async () => ({ block: 'S', relPaths: ['s.md'], entries: [] }))

  it('Haiku decide: a memória vai inteira, sem chamar o Sonnet', async () => {
    sonnet.mockClear()
    const r = await selectMemoriesWithBuscaNova(ACERVO, 'qual o preço do cardápio da padaria?', {
      preparar, sonnet, query: haikuDiz('{"usar": ["padaria/cardapio-precos.md"]}')
    })
    expect(r?.relPaths).toEqual(['padaria/cardapio-precos.md'])
    expect(r?.block).toContain('padaria/cardapio-precos.md')
    expect(sonnet).not.toHaveBeenCalled()
  })

  it('registra o uso sem o texto do pedido, com o que o modelo em observação teria feito', async () => {
    const linhas: Record<string, unknown>[] = []
    const pedido = 'qual o preço do cardápio da padaria?'
    await selectMemoriesWithBuscaNova(ACERVO, pedido, {
      preparar, sonnet, registrar: (l) => linhas.push(l), query: haikuDiz('{"usar": ["padaria/cardapio-precos.md"]}')
    })
    expect(linhas).toHaveLength(1)
    const l = linhas[0] as { sonnet: string[]; enviadas: string[]; candidatas: string[]; modelo: { decisao: string; chances: Record<string, number> } | null }
    expect(l.sonnet).toEqual(['padaria/cardapio-precos.md'])
    expect(l.enviadas).toEqual(['padaria/cardapio-precos.md'])
    expect(l.candidatas.length).toBeGreaterThan(0)
    expect(['vai', 'nenhuma', 'duvida']).toContain(l.modelo?.decisao)
    expect(Object.keys(l.modelo?.chances ?? {})).toEqual(l.candidatas)
    // Exemplo para o modelo destilado: id + os 19 sinais de cada candidata, só números.
    const sinais = (l as unknown as { sinais: Array<[string, ...number[]]> }).sinais
    expect(sinais.map((x) => x[0])).toEqual(l.candidatas)
    expect(sinais.every((x) => x.length === 20 && x.slice(1).every((n) => typeof n === 'number'))).toBe(true)
    expect(JSON.stringify(l)).not.toContain('cardápio da padaria')
  })

  it('registro ou modelo quebrado não derruba a escolha', async () => {
    const r = await selectMemoriesWithBuscaNova(ACERVO, 'qual o preço do cardápio da padaria?', {
      preparar, sonnet, query: haikuDiz('{"usar": ["padaria/cardapio-precos.md"]}'),
      registrar: () => { throw new Error('disco cheio') },
      modelo: { tipo: 'logistica', versao: 'x', caracteristicas: [], media: [], escala: [], pesos: [], vies: 0, baixo: 0.5, alto: 0.8, max: 3 }
    })
    expect(r?.relPaths).toEqual(['padaria/cardapio-precos.md'])
  })

  it('"nenhuma" é decisão: não chama o Sonnet', async () => {
    sonnet.mockClear()
    const r = await selectMemoriesWithBuscaNova(ACERVO, 'obrigado!', { preparar, sonnet, query: haikuDiz('{"usar": []}') })
    expect(r?.relPaths).toEqual([])
    expect(sonnet).not.toHaveBeenCalled()
  })

  it('resposta sem JSON, busca quebrada ou tempo esgotado: Sonnet', async () => {
    sonnet.mockClear()
    const log = () => undefined
    expect((await selectMemoriesWithBuscaNova(ACERVO, 'oi', { preparar, sonnet, log, query: haikuDiz('hmm') }))?.relPaths).toEqual(['s.md'])
    expect((await selectMemoriesWithBuscaNova(ACERVO, 'oi', { preparar: async () => Promise.reject(new Error('x')), sonnet, log }))?.relPaths).toEqual(['s.md'])
    const lento = () => new Promise<never>(() => undefined)
    expect((await selectMemoriesWithBuscaNova(ACERVO, 'oi', { preparar: lento, sonnet, log, timeoutMs: 20 }))?.relPaths).toEqual(['s.md'])
    expect(sonnet).toHaveBeenCalledTimes(3)
  })
})

describe('escolha nova: índice pronto com troca atômica', () => {
  it('memória mudou: a mensagem usa o índice anterior enquanto o novo é montado, e troca quando fica pronto', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'troca-'))
    writeFileSync(path.join(dir, 'a.md'), 'um')
    const velho = { hoje: 1 } as unknown as ContextoBusca
    const novo = { hoje: 2 } as unknown as ContextoBusca
    let terminar: (r: BuscaPreparada) => void = () => {}
    const preparar = vi.fn((): Promise<BuscaPreparada> => (preparar.mock.calls.length === 1 ? Promise.resolve({ ctx: velho, sugestoes: [] }) : new Promise((r) => (terminar = r))))
    expect(await buscaPreparada(dir, preparar)).toBe(velho)
    writeFileSync(path.join(dir, 'a.md'), 'dois')
    expect(await buscaPreparada(dir, preparar)).toBe(velho) // o novo ainda está sendo montado
    expect(preparar).toHaveBeenCalledTimes(2)
    terminar({ ctx: novo, sugestoes: [] })
    await new Promise((r) => setTimeout(r, 0))
    expect(await buscaPreparada(dir, preparar)).toBe(novo)
    expect(preparar).toHaveBeenCalledTimes(2)
  })
})

describe('árvore decide (D77)', () => {
  it('com certeza, a árvore decide e a IA não é chamada; sem certeza, a IA decide', async () => {
    const { selectMemoriesWithBuscaNova: escolher } = await import('./escolhaNova')
    const ia = vi.fn(async function* () {
      yield { type: 'assistant', message: { content: [{ type: 'text', text: '{"usar": []}' }] } }
    })
    const raw = (await import('./modeloEscolha.json')).default as Record<string, unknown>
    const certeza = { ...raw, vies: 50 }
    const duvida = { ...raw, vies: -50 }
    const registrar = vi.fn()
    const comCerteza = await escolher(ACERVO, 'qual o preço do cardápio da padaria?', { preparar, query: ia as never, modelo: certeza as never, registrar, sonnet: vi.fn() })
    expect(ia).not.toHaveBeenCalled()
    expect(comCerteza?.relPaths.length).toBeGreaterThan(0)
    expect(registrar.mock.calls.at(-1)?.[0]).toMatchObject({ decidiu: 'arvore' })
    await escolher(ACERVO, 'qual o preço do cardápio da padaria?', { preparar, query: ia as never, modelo: duvida as never, registrar, sonnet: vi.fn() })
    expect(ia).toHaveBeenCalledTimes(1)
    expect(registrar.mock.calls.at(-1)?.[0]).toMatchObject({ decidiu: 'ia' })
  })
})

describe('IA segue a árvore (D78, D84)', () => {
  it('sem certeza, a IA vê as memórias do tema (e do 2º, se apertado) e as regras gerais, mais no máximo 2 de outros assuntos', async () => {
    const { selectMemoriesWithBuscaNova: escolher } = await import('./escolhaNova')
    const ia = vi.fn(async function* () {
      yield { type: 'assistant', message: { content: [{ type: 'text', text: '{"usar": []}' }] } }
    })
    const raw = (await import('./modeloEscolha.json')).default as Record<string, unknown>
    const registrar = vi.fn()
    const ctx = await preparar()
    const temaDe = new Map(ctx.fichas.map((f) => [f.id, f.tema]))
    await escolher(ACERVO, 'qual o preço do cardápio da padaria?', { preparar, query: ia as never, modelo: { ...raw, vies: -50 } as never, registrar, sonnet: vi.fn() })
    const linha = registrar.mock.calls.at(-1)?.[0] as { candidatas: string[] }
    const contagem = new Map<string, number>()
    for (const id of linha.candidatas) if (temaDe.get(id) !== 'geral') contagem.set(temaDe.get(id)!, (contagem.get(temaDe.get(id)!) ?? 0) + 1)
    expect(linha.candidatas.length).toBeGreaterThan(0)
    expect(contagem.has('padaria')).toBe(true)
    // Fora o tema escolhido (e um 2º, se apertado), só as FORA_DO_TEMA melhores de outros assuntos.
    const outros = [...contagem].filter(([t]) => t !== 'padaria').sort((a, b) => b[1] - a[1])
    const foraDoTemaEDo2o = outros.slice(1).reduce((n, [, c]) => n + c, 0)
    expect(foraDoTemaEDo2o).toBeLessThanOrEqual(2)
  })
})

describe('versaoDoUso', () => {
  it('relê o registro de uso no máximo a cada 10 min (a busca não é remontada a cada mensagem)', () => {
    const arquivo = path.join(mkdtempSync(path.join(tmpdir(), 'uso-')), 'memoria-uso.jsonl')
    writeFileSync(arquivo, 'a\n')
    const t0 = 1_000_000
    expect(versaoDoUso(t0, arquivo)).toBe(2)
    writeFileSync(arquivo, 'a\nb\n')
    expect(versaoDoUso(t0 + USO_RELIDO_MS - 1, arquivo)).toBe(2)
    expect(versaoDoUso(t0 + USO_RELIDO_MS, arquivo)).toBe(4)
  })
})

describe('semMarcasDeAnexo', () => {
  it('tira {{midia:N}} e [Anexo: …] do texto que vai para a busca', () => {
    expect(semMarcasDeAnexo('olha {{midia:1}} e {{MIDIA:12}} [Anexo: /x/y.pdf] isso').replace(/\s+/g, ' ')).toBe('olha e isso')
  })
})
