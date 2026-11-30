/**
 * Anéis da descida (árvore em degraus, D72): quando a busca entra num tema, as memórias dele se
 * arrumam em volta do tema, um anel por degrau — observações e fast no centro, depois curto,
 * médio, longo e, por fora, as regras gerais (tema `geral`). A descida acende de dentro para fora. Puro: a tela só anima até estas posições.
 */
import type { GrafoMonitor } from '@shared/monitorMemorias'

export const DEGRAUS = [
  { id: 'observacao-fast', nome: 'Observações e fast', niveis: ['observacao', 'fast'] },
  { id: 'curto', nome: 'Curto', niveis: ['curto'] },
  { id: 'medio', nome: 'Médio', niveis: ['medio'] },
  { id: 'longo', nome: 'Longo', niveis: ['longo'] },
  // Último degrau da descida: as regras gerais (tema `geral`), de qualquer nível.
  { id: 'geral', nome: 'Regras gerais', niveis: [] }
] as const

export interface Aneis {
  centro: { x: number; y: number }
  /** Raio de cada degrau, na ordem de DEGRAUS (unidades do grafo). */
  raios: number[]
  /** Quantas memórias do tema em cada degrau. */
  contagem: number[]
  pos: Record<string, { x: number; y: number }>
}

/** Distância entre anéis: 5% do tamanho do acervo desenhado (o tema cabe na tela ao aproximar). */
export function unidadeDosAneis(g: GrafoMonitor): number {
  const xs = g.memorias.map((m) => m.x)
  const ys = g.memorias.map((m) => m.y)
  const extensao = Math.max(Math.max(...xs, 0) - Math.min(...xs, 0), Math.max(...ys, 0) - Math.min(...ys, 0), 1)
  return extensao * 0.05
}

export function posicoesEmAneis(g: GrafoMonitor, tema: string, unidade = unidadeDosAneis(g)): Aneis | null {
  const t = g.temas.find((x) => x.id === tema)
  if (!t) return null
  const centro = { x: t.x, y: t.y }
  const raios = DEGRAUS.map((_, i) => unidade * (i + 1))
  const pos: Aneis['pos'] = {}
  const contagem = DEGRAUS.map((d, i) => {
    const doAnel = g.memorias
      .filter((m) => (d.id === 'geral' ? m.tema === 'geral' : m.tema === tema && (d.niveis as readonly string[]).includes(m.nivel)))
      .sort((a, b) => a.id.localeCompare(b.id))
    // Cada anel começa num ângulo diferente: memórias de anéis vizinhos não ficam em fila.
    doAnel.forEach((m, k) => {
      const ang = (2 * Math.PI * k) / doAnel.length + i * 0.6
      pos[m.id] = { x: centro.x + raios[i] * Math.cos(ang), y: centro.y + raios[i] * Math.sin(ang) }
    })
    return doAnel.length
  })
  return { centro, raios, contagem, pos }
}
