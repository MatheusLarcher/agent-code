/**
 * Mensagens entre o processo principal (buscaHost.ts) e as threads das memórias: a da busca
 * (buscaWorker.ts) e a do bibliotecário (bibliotecarioWorker.ts). Mesmo protocolo nas duas.
 */
import type { Passo } from './descida'

/** Onde e como montar a busca. `chave` muda quando as memórias ou o registro de uso mudam. */
export interface ConfigBusca {
  dir: string
  chave: string
  /** Cache de vetores em disco. */
  cacheDir: string
  /** Registro de uso (o nível de cada memória depende do último uso, P66). */
  arquivoUso: string
  /** Modelo de sentido. */
  modelo: string
}

export type OpBusca =
  | { op: 'aquecer' }
  | { op: 'descer'; pedido: string; conversa: string; temaDaConversa: string | null }
  | { op: 'candidatas'; pedido: string; conversa: string; temasIA: string[] | null }
  | { op: 'semContradicao'; ids: string[] }
  | { op: 'parecidas'; texto: string; n: number }
  | { op: 'grafoMonitor' }

export type PedidoBusca = ConfigBusca & OpBusca

/** Do processo principal para a thread (`P`: o pedido que aquela thread entende). */
export type ParaThread<P> =
  | { tipo: 'pedido'; id: number; pedido: P }
  /** Resposta a um `embed` da thread: o cálculo de sentido roda no processo do modelo (embedHost.ts). */
  | { tipo: 'embed'; id: number; vetores?: number[][]; erro?: string }

export type ParaBusca = ParaThread<PedidoBusca>

/** Da thread para o processo principal. */
export type DaThread =
  | { tipo: 'resultado'; id: number; resultado: unknown }
  | { tipo: 'erro'; id: number; erro: string }
  | { tipo: 'passo'; id: number; passo: Passo }
  | { tipo: 'embed'; id: number; model: string; texts: string[] }
