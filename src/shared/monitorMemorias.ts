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
  /** Conversa da mensagem: a conversa mostra a busca simplificada embaixo dela. */
  convId?: string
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
  memorias: Array<{ id: string; tema: string; nivel: string; importancia: number; titulo: string; x: number; y: number; categoria?: string | null }>
  ligacoes: Array<{ a: string; b: string; tipo: string }>
}

/**
 * Tipo da memória → grupo com nome e cor, para a árvore e o grafo (pedido do usuário: "o que for regra
 * etc., cada um de uma cor"). Junta os tipos do memorista e os do formato de memória do Claude.
 */
export const GRUPOS_MEMORIA: Record<string, { nome: string; cor: string }> = {
  regra: { nome: 'Regra', cor: '#d9774f' },
  correcao: { nome: 'Correção', cor: '#e05d5d' },
  preferencia: { nome: 'Preferência', cor: '#b98bd6' },
  decisao: { nome: 'Decisão', cor: '#e0b44f' },
  conhecimento: { nome: 'Conhecimento', cor: '#5b9bd5' },
  projeto: { nome: 'Projeto', cor: '#5fb39a' },
  infra: { nome: 'Infraestrutura', cor: '#4fb7c9' },
  referencia: { nome: 'Referência', cor: '#a3a36b' },
  outro: { nome: 'Sem tipo', cor: '#8a8f98' }
}
const TIPO_PARA_GRUPO: Record<string, string> = { instrucao: 'regra', feedback: 'regra', correcao: 'correcao', preferencia: 'preferencia', user: 'preferencia', decisao: 'decisao', conhecimento: 'conhecimento', project: 'projeto', infra: 'infra', reference: 'referencia' }
export const grupoDaMemoria = (categoria: string | null | undefined): string => TIPO_PARA_GRUPO[categoria ?? ''] ?? 'outro'

/** Nível da memória → símbolo e cor (pedido do usuário: cada nível com símbolo e cor próprios). */
export const NIVEIS_MEMORIA: Record<string, { simbolo: string; nome: string; cor: string }> = {
  observacao: { simbolo: '★', nome: 'Observação', cor: '#e8c547' },
  fast: { simbolo: '⚡', nome: 'Fast', cor: '#ff8a5c' },
  curto: { simbolo: '●', nome: 'Curto', cor: '#7ccf7f' },
  medio: { simbolo: '◐', nome: 'Médio', cor: '#6aaee8' },
  longo: { simbolo: '○', nome: 'Longo', cor: '#9aa0aa' }
}

/** Painel de desempenho do Monitor (4.4): tempos médios, em ms (null = sem dado no período). */
export interface ResumoPeriodo {
  mensagens: number
  /** Escolha das memórias quando alguma memória relevante entrou. */
  msAcharMemoria: number | null
  /** Escolha das memórias em todas as mensagens (inclusive sem memória). */
  msEscolha: number | null
  /** Do envio até o agente começar a responder (1º texto). */
  msComecarResposta: number | null
  /** Do envio até a resposta completa. */
  msResposta: number | null
}
export interface ResumoUso {
  hoje: ResumoPeriodo
  semana: ResumoPeriodo
}
