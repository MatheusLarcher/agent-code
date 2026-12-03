/** O estado da sincronização em paralelo local ↔ nuvem, para a tela. */
export interface CloudSyncStatus {
  /** A chave nas Configurações. */
  ligado: boolean
  /** 'aguardando': ligada, mas o app não está no PostgreSQL local (ou não há conexão salva). */
  estado: 'desligado' | 'aguardando' | 'sincronizando' | 'ok' | 'erro'
  /** Fim da última rodada que terminou (ms). */
  ultimaEm: number | null
  /** O que a última rodada copiou e apagou. */
  enviados: number
  recebidos: number
  apagados: number
  /** Linhas que um lado recusou na última rodada (tentadas de novo na próxima). */
  falhas: number
  /** Mensagem do erro, em português, quando `estado` é 'erro' ou há falhas. */
  erro?: string
}
