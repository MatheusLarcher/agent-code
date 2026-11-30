import { describe, expect, it } from 'vitest'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'
import { linhasDaArvore, nomeDaMemoria, quadrosDaArvore } from './arvore'

const exec: ExecucaoMonitor = {
  id: 'x', em: '', origem: 'mensagem', pedido: 'o pregão', temConversa: false, estado: 'pronto', msTotal: 60,
  passos: [
    { etapa: 'palavras-chave', ms: 5, dados: { palavras: [{ palavra: 'pregao' }] } },
    { etapa: 'tema', ms: 40, dados: { tema: 'gabarito', por: 'busca', temasIA: ['gabarito'] } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'observacao-fast', memorias: 0, candidatas: [], resultado: 'vazio' } },
    { etapa: 'degrau', ms: 41, dados: { degrau: 'curto', memorias: 2, resultado: 'nada', candidatas: [{ id: 'gabarito/cards.md', chance: 0.1 }] } },
    { etapa: 'degrau', ms: 42, dados: { degrau: 'medio', memorias: 3, resultado: 'forte', candidatas: [{ id: 'gabarito/pregao-continua.md', chance: 0.91 }] } },
    { etapa: 'degrau', ms: 43, dados: { degrau: 'geral', memorias: 3, resultado: 'nada', candidatas: [] } },
    { etapa: 'decisao', ms: 44, dados: { injetar: ['gabarito/pregao-continua.md'], precisaIA: false } }
  ],
  enviadas: ['gabarito/pregao-continua.md']
}

describe('árvore em degraus do Monitor', () => {
  it('de cima para baixo: mensagem, palavras, tema, os 5 degraus (o não olhado aparece como pulado), decisão, prompt', () => {
    const l = linhasDaArvore(exec)
    expect(l.map((x) => x.chave)).toEqual(['mensagem', 'palavras', 'tema', 'degrau-observacao-fast', 'degrau-curto', 'degrau-medio', 'degrau-longo', 'degrau-geral', 'decisao', 'prompt'])
    expect(l.find((x) => x.chave === 'degrau-medio')).toMatchObject({ estado: 'parou', etiquetas: [{ nome: 'pregao continua', tipo: 'forte', escolhida: true }] })
    expect(l.find((x) => x.chave === 'degrau-longo')).toMatchObject({ estado: 'pulado', quadro: l.find((x) => x.chave === 'decisao')!.quadro })
  })

  it('um quadro da linha do tempo por passo, na ordem', () => {
    const q = quadrosDaArvore(linhasDaArvore(exec))
    expect(q.length).toBe(9) // mensagem + 7 passos + prompt
    expect(q[0].titulo).toContain('Mensagem')
    expect(q.at(-1)?.titulo).toBe('Entrou no prompt')
    expect(nomeDaMemoria('a/b-c_d.md')).toBe('b c d')
  })
})

describe('árvore completa (até quem não foi escolhido)', () => {
  it('todas as memórias do degrau, temas que perderam, degrau não olhado completado pelo grafo, com nível e tipo', () => {
    const grafo = {
      temas: [],
      ligacoes: [],
      memorias: [
        { id: 'gabarito/pregao-continua.md', tema: 'gabarito', nivel: 'medio', importancia: 3, titulo: 'Pregão continua', x: 0, y: 0, categoria: 'project' },
        { id: 'gabarito/cards.md', tema: 'gabarito', nivel: 'curto', importancia: 3, titulo: 'Cards só com aprovação', x: 0, y: 0, categoria: 'feedback' },
        { id: 'gabarito/antiga.md', tema: 'gabarito', nivel: 'longo', importancia: 3, titulo: 'Antiga', x: 0, y: 0, categoria: 'reference' }
      ]
    }
    const e: ExecucaoMonitor = {
      ...exec,
      passos: exec.passos.map((p) =>
        p.etapa === 'tema' ? { ...p, dados: { ...p.dados, votos: { gabarito: 12, brotai: 3 } } } : p.etapa === 'degrau' && p.dados.degrau === 'curto' ? { ...p, dados: { ...p.dados, todas: [{ id: 'gabarito/cards.md', chance: 0.1 }, { id: 'gabarito/outra.md', chance: null }] } } : p
      )
    }
    const l = linhasDaArvore(e, grafo)
    const tema = l.find((x) => x.chave === 'tema')!
    expect(tema.etiquetas.map((x) => x.nome)).toEqual(['gabarito · 12 votos', 'brotai · 3 votos'])
    const curto = l.find((x) => x.chave === 'degrau-curto')!
    expect(curto.etiquetas).toHaveLength(2)
    expect(curto.etiquetas[0]).toMatchObject({ nome: 'Cards só com aprovação', nivel: 'curto', grupo: 'regra', avaliada: true })
    expect(curto.etiquetas[1].avaliada).toBeUndefined()
    const longo = l.find((x) => x.chave === 'degrau-longo')!
    expect(longo).toMatchObject({ estado: 'pulado', etiquetas: [{ nome: 'Antiga', grupo: 'referencia' }] })
  })

  it('tempo sempre em segundos', async () => {
    const { segundos } = await import('./arvore')
    expect(segundos(65)).toBe('< 1 seg')
    expect(segundos(2509)).toBe('2,5 seg')
  })
})
