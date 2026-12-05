/**
 * Lado da thread das memórias (buscaWorker.ts, bibliotecarioWorker.ts): recebe os pedidos do
 * processo principal e responde. O cálculo de sentido (embeddings) NÃO roda na thread: é pedido
 * ao processo principal, que o passa ao processo do modelo — o modelo fica carregado uma vez só.
 * Nada aqui importa 'electron' nem a store do app.
 */
import { parentPort } from 'node:worker_threads'
import { definirCalculoPadrao } from '../../memoryRanker'
import type { DaThread, ParaThread } from './buscaProtocolo'
import type { Passo } from './descida'

export function servirNaThread<P>(executar: (pedido: P, aoPasso: (p: Passo) => void) => Promise<unknown>): void {
  const porta = parentPort
  if (!porta) throw new Error('a thread das memórias precisa rodar como worker_threads')
  const enviar = (msg: DaThread): void => porta.postMessage(msg)
  const calculos = new Map<number, { resolve(v: number[][]): void; reject(e: Error): void }>()
  let proximoCalculo = 1

  definirCalculoPadrao(
    (model, texts) =>
      new Promise<number[][]>((resolve, reject) => {
        const id = proximoCalculo++
        calculos.set(id, { resolve, reject })
        enviar({ tipo: 'embed', id, model, texts })
      })
  )

  porta.on('message', (msg: ParaThread<P>) => {
    if (msg.tipo === 'embed') {
      const c = calculos.get(msg.id)
      if (!c) return
      calculos.delete(msg.id)
      if (msg.vetores) c.resolve(msg.vetores)
      else c.reject(new Error(msg.erro ?? 'cálculo de sentido sem resposta'))
      return
    }
    const { id, pedido } = msg
    // Promise.resolve().then: erro síncrono de `executar` também vira resposta de erro.
    Promise.resolve()
      .then(() => executar(pedido, (passo) => enviar({ tipo: 'passo', id, passo })))
      .then(
        (resultado) => enviar({ tipo: 'resultado', id, resultado }),
        (error: unknown) => enviar({ tipo: 'erro', id, erro: error instanceof Error ? error.message : String(error) })
      )
  })
}
