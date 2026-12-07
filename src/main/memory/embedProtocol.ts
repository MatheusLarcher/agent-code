/** Mensagens entre embedHost.ts (processo principal) e embedWorker.ts. */
export interface EmbedRequest {
  id: number
  model: string
  texts: string[]
  /** Pasta gravável onde o modelo baixado fica (definirPastaModelos). */
  cacheDir?: string
}

export interface EmbedReply {
  id: number
  vectors?: number[][]
  error?: string
}
