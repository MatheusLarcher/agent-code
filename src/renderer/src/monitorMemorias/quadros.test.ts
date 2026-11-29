import { describe, expect, it } from 'vitest'
import type { ExecucaoMonitor, GrafoMonitor } from '@shared/monitorMemorias'
import { montarQuadros } from './quadros'

const grafo: GrafoMonitor = {
  temas: [{ id: 'gabarito', cor: '#111', x: 0, y: 0, total: 2 }, { id: 'brotai', cor: '#222', x: 5, y: 5, total: 1 }],
  memorias: [
    { id: 'gabarito/pregao.md', tema: 'gabarito', nivel: 'medio', importancia: 3, titulo: 'Pregão', x: 0, y: 1 },
    { id: 'gabarito/cards.md', tema: 'gabarito', nivel: 'curto', importancia: 3, titulo: 'Cards', x: 1, y: 0 },
    { id: 'brotai/precos.md', tema: 'brotai', nivel: 'medio', importancia: 3, titulo: 'Preços', x: 5, y: 6 }
  ],
  ligacoes: []
}
const exec: ExecucaoMonitor = {
  id: 'x', em: '', origem: 'mensagem', pedido: 'o pregão', temConversa: true, estado: 'pronto', msTotal: 900,
  passos: [
    { etapa: 'palavras-chave', ms: 5, dados: { palavras: [{ palavra: 'pregao', memorias: ['gabarito/pregao.md', 'brotai/precos.md'] }] } },
    { etapa: 'tema', ms: 40, dados: { tema: 'gabarito' } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'curto', resultado: 'nada', candidatas: [{ id: 'gabarito/cards.md', chance: 0.1 }] } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'medio', resultado: 'forte', candidatas: [{ id: 'gabarito/pregao.md', chance: 0.9 }] } },
    { etapa: 'decisao', ms: 42, dados: { injetar: ['gabarito/pregao.md'], precisaIA: false } }
  ],
  enviadas: ['gabarito/pregao.md']
}

describe('quadros da busca no grafo', () => {
  const q = montarQuadros(exec, grafo)
  it('um quadro por passo, mais o início e o prompt', () => {
    expect(q.map((x) => x.titulo)).toEqual(['Mensagem recebida', 'Palavras-chave: pregao', 'Tema: gabarito', 'Curto: nada', 'Médio: forte', 'O algoritmo decidiu sozinho', 'Entrou no prompt: 1'])
  })
  it('o tema apaga as palavras de outros temas; a descida marca o nível e as candidatas', () => {
    expect(q[1].marcas.get('brotai/precos.md')).toBe('palavra')
    expect(q[2].marcas.has('brotai/precos.md')).toBe(false)
    expect(q[3].marcas.get('gabarito/cards.md')).toBe('fraca')
    expect(q[4].marcas.get('gabarito/pregao.md')).toBe('forte')
    expect(q[5].marcas.get('gabarito/pregao.md')).toBe('escolhida')
    expect(q[6].prompt).toEqual(['gabarito/pregao.md'])
  })
  it('sem grafo ainda, não quebra', () => {
    expect(montarQuadros(exec, null)).toHaveLength(7)
  })
})

describe('anéis da descida', () => {
  it('memórias do tema vão para o anel do seu degrau, de dentro para fora; outros temas ficam de fora', async () => {
    const { posicoesEmAneis } = await import('./aneis')
    const a = posicoesEmAneis(grafo, 'gabarito', 1)!
    expect(a.contagem).toEqual([0, 1, 1, 0, 0])
    const dist = (id: string): number => Math.hypot(a.pos[id].x - a.centro.x, a.pos[id].y - a.centro.y)
    expect(dist('gabarito/cards.md')).toBeCloseTo(2) // curto: 2º anel
    expect(dist('gabarito/pregao.md')).toBeCloseTo(3) // médio: 3º anel
    expect(a.pos['brotai/precos.md']).toBeUndefined()
  })

  it('cada quadro sabe em que degrau a descida está', () => {
    const q = montarQuadros(exec, grafo)
    expect(q.find((x) => x.titulo.startsWith('Médio'))?.degrau).toBe('medio')
    expect(q[0].degrau).toBeNull()
  })
})
