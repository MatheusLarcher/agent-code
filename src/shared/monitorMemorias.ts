/**
 * Monitor de memórias (D73): o que a tela mostra de cada seleção de memórias — a mesma forma para
 * as mensagens ao vivo e para os registros dos testes (scripts/arvore/medir-descida.ts).
 */

export interface PassoMonitor {
  /** 'palavras-chave' | 'tema' | 'degrau' | 'decisao' (descida.ts). */
  etapa: string
  /** Milissegundos desde o início da seleção. */
  ms: number
  dados: Record<string, unknown>
}

export interface ExecucaoMonitor {
  id: string
  /** ISO. */
  em: string
  origem: 'mensagem' | 'subagente' | 'teste'
  /** A mensagem (até 400 caracteres). */
  pedido: string
  temConversa: boolean
  estado: 'rodando' | 'pronto' | 'erro'
  passos: PassoMonitor[]
  /** O que a árvore em degraus decidiu (hoje em observação: quem decide é a IA). */
  arvore?: { tema: string | null; temaPor: string; parouEm: string | null; injetar: string[]; duvida: string[]; precisaIA: boolean; msTotal: number }
  /** A chamada à IA, quando houve. */
  ia?: { modelo: string; candidatas: string[]; escolhidas: string[] | null; ms: number }
  /** O que foi injetado no prompt; [] = sem injeção; null = sem decisão (volta ao seletor antigo). */
  enviadas?: string[] | null
  /** Só nos testes: a resposta certa. */
  esperadas?: string[]
  msTotal?: number
  erro?: string
}

/** Execuções guardadas para o histórico da tela (memória do processo, não vai para o disco). */
export const MONITOR_MAX_EXECUCOES = 100

/** O grafo das memórias para a tela (posições já calculadas no app). */
export interface GrafoMonitor {
  temas: Array<{ id: string; cor: string; x: number; y: number; total: number }>
  memorias: Array<{ id: string; tema: string; nivel: string; importancia: number; titulo: string; x: number; y: number }>
  ligacoes: Array<{ a: string; b: string; tipo: string }>
}
