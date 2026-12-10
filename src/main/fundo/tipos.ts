/**
 * Trabalho em segundo plano que o agente deixou rodando (script destacado,
 * run_in_background, Monitor, subagente). Fica num arquivo JSON local deste PC
 * (pids só valem aqui) para o app lembrar dele depois de reiniciar.
 */
export type FundoEstado = 'ativo' | 'concluido' | 'cancelado' | 'desistiu'

export interface TrabalhoFundo {
  id: string
  convId: string
  cwd: string
  /** Curto. */
  titulo: string
  /** O que precisa estar pronto no fim. */
  objetivo: string
  /** Como continuar SEM refazer o que já foi feito (comando/instrução). */
  retomar: string
  /** Processo destacado, se houver. */
  pid: number | null
  /** Caminho absoluto do arquivo de progresso, se houver. */
  log: string | null
  /** Regex (texto) que, achada no fim do log, prova que terminou. */
  marcaFim: string | null
  /** Log sem atualizar há mais que isso (e pid vivo) = travado. Padrão 20. */
  paradoMin: number
  estado: FundoEstado
  criadoEm: string
  atualizadoEm: string
  /** Quantas vezes o app acordou a conversa por parou/travado (ou incerto). */
  retomadas: number
  acordadoEm: string | null
  ultimoMotivo: string | null
  /** 1ª checagem que viu o problema (evita falso positivo). */
  pendente: { motivo: string; desde: string } | null
  /** Quantas vezes o app acordou a conversa por 'terminou' (opcional: registros antigos não têm). */
  avisosFim?: number
  /** Qual parada já foi avisada (pid morto ou log parado); a mesma não é avisada de novo. */
  avisoParou?: string | null
  /** Tarefa que o CLI marcou como segundo plano, registrada pelo app sozinho (tarefaSdk.ts). */
  sdk?: TarefaSdk
}

/** Tarefa de segundo plano do SDK (subagente, shell…): vive só enquanto a sessão vive. */
export interface TarefaSdk {
  taskId: string
  toolUseId: string | null
  /** local_agent, local_bash… (o que o CLI disser). */
  tipo: string | null
  /** Último sinal de trabalho da tarefa (task_progress, passo do subagente). */
  ultimoProgressoEm: string
  ultimaFerramenta: string | null
  passos: number | null
  /** acordado = o agente já foi chamado por esta parada; avisado = o usuário também. */
  fase: 'acordado' | 'avisado' | null
  faseEm: string | null
}

export const PARADO_MIN_PADRAO = 20

/** Começo de toda mensagem do vigia para a conversa. */
export const PREFIXO_FUNDO = '[Agent Code · trabalho em segundo plano] '
