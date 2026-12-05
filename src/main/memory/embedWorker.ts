/**
 * Processo do cálculo de embeddings (embedHost.ts), construído em
 * out/main/embedWorker.js. No app roda como utilityProcess: o onnxruntime fica
 * fora do processo principal (que segura a janela) e uma falha nativa dele não
 * derruba o app. Em Node puro (scripts) roda como worker_threads.
 *
 * Um pedido por vez: dois cálculos em paralelo só brigariam pelos mesmos núcleos.
 * Nada aqui pode importar 'electron'.
 */
import { embedTexts } from './embedCore'
import type { EmbedReply, EmbedRequest } from './embedProtocol'

interface Port {
  post(msg: EmbedReply): void
  onMessage(cb: (msg: EmbedRequest) => void): void
}

async function openPort(): Promise<Port> {
  const utility = (process as unknown as { parentPort?: { postMessage(m: unknown): void; on(e: 'message', cb: (e: { data: unknown }) => void): void } }).parentPort
  if (utility) {
    return {
      post: (msg) => utility.postMessage(msg),
      onMessage: (cb) => utility.on('message', (e) => cb(e.data as EmbedRequest))
    }
  }
  const { parentPort } = await import('node:worker_threads')
  if (!parentPort) throw new Error('embedWorker precisa rodar como utilityProcess ou worker_threads')
  return {
    post: (msg) => parentPort.postMessage(msg),
    onMessage: (cb) => parentPort.on('message', cb)
  }
}

void openPort().then((port) => {
  let fila: Promise<void> = Promise.resolve()
  port.onMessage((req) => {
    fila = fila.then(async () => {
      try {
        port.post({ id: req.id, vectors: await embedTexts(req.model, req.texts, req.cacheDir) })
      } catch (error) {
        port.post({ id: req.id, error: error instanceof Error ? error.message : String(error) })
      }
    })
  })
})
