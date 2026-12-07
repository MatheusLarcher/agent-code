/**
 * Lado do processo principal das threads das memórias (buscaWorker.ts e bibliotecarioWorker.ts):
 * abre a thread sob demanda, numera os pedidos, repassa os passos da árvore (o Monitor acompanha
 * ao vivo), atende os pedidos de cálculo de sentido da thread e recria a thread se ela morrer.
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { DaThread, ParaThread, PedidoBusca } from './buscaProtocolo'
import type { Passo } from './descida'

export interface HostBusca<P = PedidoBusca> {
  pedir(pedido: P, aoPasso?: (p: Passo) => void): Promise<unknown>
  parar(): void
}

export interface OpcoesHostBusca {
  workerPath: string
  /** Cálculo de sentido pedido pela thread (no app: o processo do modelo, embedHost.ts). */
  embed(model: string, texts: string[]): Promise<number[][]>
}

/** O arquivo da thread junto do bundle do main (ou um nível acima, de um chunk); `null` sem bundle (testes). */
export function caminhoDaThread(arquivo: string): string | null {
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    return [join(here, arquivo), join(here, '..', arquivo)].find((p) => existsSync(p)) ?? null
  } catch {
    return null
  }
}

export const caminhoDaThreadDeBusca = (): string | null => caminhoDaThread('buscaWorker.js')

interface Pendente {
  resolve(v: unknown): void
  reject(e: Error): void
  aoPasso?: (p: Passo) => void
}

export function criarHostBusca<P = PedidoBusca>(o: OpcoesHostBusca): HostBusca<P> {
  let worker: Worker | null = null
  let proximo = 1
  const pendentes = new Map<number, Pendente>()

  const abrir = (): Worker => {
    const w = new Worker(o.workerPath)
    w.unref()
    const enviar = (msg: ParaThread<P>): void => w.postMessage(msg)
    w.on('message', (msg: DaThread) => {
      if (msg?.tipo === 'embed') {
        o.embed(msg.model, msg.texts).then(
          (vetores) => enviar({ tipo: 'embed', id: msg.id, vetores }),
          (e: unknown) => enviar({ tipo: 'embed', id: msg.id, erro: e instanceof Error ? e.message : String(e) })
        )
        return
      }
      const p = pendentes.get(msg?.id)
      if (!p) return
      if (msg.tipo === 'passo') {
        try {
          p.aoPasso?.(msg.passo)
        } catch {
          /* quem acompanha nunca derruba a busca */
        }
        return
      }
      pendentes.delete(msg.id)
      if (msg.tipo === 'resultado') p.resolve(msg.resultado)
      else p.reject(new Error(msg.erro))
    })
    const perdida = (motivo: string): void => {
      if (worker === w) worker = null
      for (const p of pendentes.values()) p.reject(new Error(`A busca de memórias parou (${motivo}).`))
      pendentes.clear()
    }
    w.on('error', (e) => perdida(e.message))
    w.on('exit', (code) => perdida(`código ${code}`))
    return w
  }

  return {
    pedir(pedido, aoPasso) {
      worker ??= abrir()
      const w = worker
      const id = proximo++
      return new Promise((resolve, reject) => {
        pendentes.set(id, { resolve, reject, aoPasso })
        try {
          w.postMessage({ tipo: 'pedido', id, pedido } satisfies ParaThread<P>)
        } catch (e) {
          pendentes.delete(id)
          reject(e instanceof Error ? e : new Error(String(e)))
        }
      })
    },
    parar() {
      const w = worker
      worker = null
      void w?.terminate()
    }
  }
}
