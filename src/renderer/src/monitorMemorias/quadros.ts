/**
 * Os quadros da animação da busca no grafo (D75): cada passo da seleção vira um quadro com o que
 * acende. Puro (sem sigma): a tela só desenha o quadro atual.
 */
import type { ExecucaoMonitor, GrafoMonitor } from '@shared/monitorMemorias'

export type Marca = 'palavra' | 'pool' | 'fraca' | 'duvida' | 'forte' | 'ia' | 'escolhida'

export interface Quadro {
  titulo: string
  /** Tempo real do passo (ms desde o início da seleção). */
  ms: number | null
  /** Tema em foco: o resto do grafo apaga. null = acervo todo. */
  tema: string | null
  marcas: Map<string, Marca>
  /** Chance de cada candidata (para o tamanho do halo). */
  chances: Map<string, number>
  /** Memórias ligadas ao nó "prompt". */
  prompt: string[]
  /** Degrau da descida em que a busca está (ou parou). null = ainda não desceu. */
  degrau: string | null
}

const NIVEIS_DO_DEGRAU: Record<string, readonly string[]> = { 'observacao-fast': ['observacao', 'fast'], curto: ['curto'], medio: ['medio'], longo: ['longo'] }
const NOME_DEGRAU: Record<string, string> = { 'observacao-fast': 'Observações e fast', curto: 'Curto', medio: 'Médio', longo: 'Longo', geral: 'Regras gerais' }
const ORDEM: readonly Marca[] = ['palavra', 'pool', 'fraca', 'duvida', 'ia', 'forte', 'escolhida']

/** Marca mais forte vence (escolhida > forte > ia > dúvida > fraca > pool > palavra). */
function marcar(m: Map<string, Marca>, id: string, nova: Marca): void {
  const atual = m.get(id)
  if (!atual || ORDEM.indexOf(nova) > ORDEM.indexOf(atual)) m.set(id, nova)
}

export function montarQuadros(e: ExecucaoMonitor, g: GrafoMonitor | null): Quadro[] {
  const out: Quadro[] = []
  let tema: string | null = null
  let degrau: string | null = null
  let marcas = new Map<string, Marca>()
  const chances = new Map<string, number>()
  const push = (titulo: string, ms: number | null, prompt: string[] = []): void =>
    void out.push({ titulo, ms, tema, marcas: new Map(marcas), chances: new Map(chances), prompt, degrau })

  push('Mensagem recebida', 0)
  for (const p of e.passos) {
    const d = p.dados
    if (p.etapa === 'palavras-chave') {
      const ps = (d.palavras as Array<{ palavra: string; memorias?: string[] }>) ?? []
      for (const k of ps) for (const id of k.memorias ?? []) marcar(marcas, id, 'palavra')
      push(ps.length ? `Palavras-chave: ${ps.map((k) => k.palavra).join(', ')}` : 'Nenhuma palavra-chave', p.ms)
    } else if (p.etapa === 'tema') {
      tema = (d.tema as string) ?? null
      // Ao escolher o tema, só ficam acesas as palavras dentro dele.
      if (tema && g) {
        const doTema = new Set(g.memorias.filter((m) => m.tema === tema).map((m) => m.id))
        marcas = new Map([...marcas].filter(([id]) => doTema.has(id)))
      }
      push(tema ? `Tema: ${tema}` : 'Sem tema: acervo todo', p.ms)
    } else if (p.etapa === 'degrau') {
      degrau = String(d.degrau)
      const niveis = NIVEIS_DO_DEGRAU[degrau]
      if (g) {
        for (const m of g.memorias) {
          const noDegrau = degrau === 'geral' ? m.tema === 'geral' : (!tema || m.tema === tema) && m.tema !== 'geral' && !!niveis?.includes(m.nivel)
          if (noDegrau) marcar(marcas, m.id, 'pool')
        }
      }
      for (const c of (d.candidatas as Array<{ id: string; chance: number }>) ?? []) {
        chances.set(c.id, c.chance)
        marcar(marcas, c.id, c.chance >= 0.8 ? 'forte' : c.chance >= 0.5 ? 'duvida' : 'fraca')
      }
      push(`${NOME_DEGRAU[degrau] ?? degrau}: ${String(d.resultado)}`, p.ms)
    } else if (p.etapa === 'decisao') {
      for (const id of (d.injetar as string[]) ?? []) marcar(marcas, id, 'escolhida')
      push(d.precisaIA ? 'Nada forte: decide a IA' : 'O algoritmo decidiu sozinho', p.ms)
    }
  }
  if (e.ia) {
    for (const id of e.ia.candidatas) marcar(marcas, id, 'ia')
    for (const id of e.ia.escolhidas ?? []) marcas.set(id, 'escolhida')
    push(`IA (${e.ia.modelo}): ${e.ia.escolhidas?.length ? `${e.ia.escolhidas.length} escolhida(s)` : 'nenhuma'}`, e.msTotal ?? null)
  }
  if (e.enviadas) push(e.enviadas.length ? `Entrou no prompt: ${e.enviadas.length}` : 'Sem injeção de memória', e.msTotal ?? null, e.enviadas)
  return out
}
