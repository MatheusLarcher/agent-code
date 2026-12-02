import { parentPort } from 'node:worker_threads'
import { scanMemoryTree, type ScanRequest } from './memoryScan'

/**
 * worker_threads da varredura de memórias (memoryScanRunner.ts). Nada aqui pode
 * importar 'electron'. Responde cada pedido com blocos `{ id, entries }` e, no
 * fim, `{ id, done: true, rootExists }` ou `{ id, done: true, error }`.
 */
parentPort?.on('message', (message: { id: number; request: ScanRequest }) => {
  const { id, request } = message
  void scanMemoryTree(request, (entries) => parentPort?.postMessage({ id, entries }))
    .then(({ rootExists }) => parentPort?.postMessage({ id, done: true, rootExists }))
    .catch((error: unknown) => parentPort?.postMessage({ id, done: true, error: error instanceof Error ? error.message : String(error) }))
})
