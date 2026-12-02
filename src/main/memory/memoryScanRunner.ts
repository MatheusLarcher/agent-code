import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { scanMemoryTree, type ScanEntry, type ScanRequest } from './memoryScan'

/**
 * Leva a varredura das memórias para um worker_threads (memoryScanWorker.ts),
 * no mesmo molde do worker de skills (skills/skillSync.ts): um worker só,
 * pedidos numerados, e o worker que morre recusa os pedidos em voo e é recriado
 * no próximo. Sem o bundle do worker (testes), roda `scanMemoryTree` na própria
 * thread — ela já é assíncrona e cede o loop entre blocos.
 */
export type ScanRunner = (request: ScanRequest, onEntries: (entries: ScanEntry[]) => void) => Promise<{ rootExists: boolean }>

const WORKER_FILE = 'memoryScanWorker.js'

function workerPath(): string | null {
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    return [join(here, WORKER_FILE), join(here, '..', WORKER_FILE)].find((path) => existsSync(path)) ?? null
  } catch {
    return null
  }
}

interface Pending {
  onEntries: (entries: ScanEntry[]) => void
  resolve: (value: { rootExists: boolean }) => void
  reject: (error: Error) => void
}

interface Reply {
  id: number
  entries?: ScanEntry[]
  done?: boolean
  rootExists?: boolean
  error?: string
}

const inlineRunner: ScanRunner = (request, onEntries) => scanMemoryTree(request, onEntries)

export function workerScanRunner(path: string | null = workerPath()): ScanRunner {
  if (!path) return inlineRunner
  const file = path
  let worker: Worker | null = null
  let nextId = 1
  const pending = new Map<number, Pending>()

  const spawn = (): Worker => {
    const created = new Worker(file)
    created.unref()
    created.on('message', (reply: Reply) => {
      const entry = pending.get(reply.id)
      if (!entry) return
      if (reply.entries) entry.onEntries(reply.entries)
      if (!reply.done) return
      pending.delete(reply.id)
      if (reply.error) entry.reject(new Error(reply.error))
      else entry.resolve({ rootExists: reply.rootExists !== false })
    })
    const lost = (reason: string): void => {
      if (worker === created) worker = null
      for (const entry of pending.values()) entry.reject(new Error(`O worker de memórias parou (${reason}).`))
      pending.clear()
    }
    created.on('error', (error) => lost(error.message))
    created.on('exit', (code) => lost(`código ${code}`))
    return created
  }

  return (request, onEntries) => {
    worker ??= spawn()
    const id = nextId++
    return new Promise((resolve, reject) => {
      pending.set(id, { onEntries, resolve, reject })
      worker!.postMessage({ id, request })
    })
  }
}

let shared: ScanRunner | null = null

/** O executor do processo: worker quando o bundle existe, senão na própria thread. */
export function memoryScanRunner(): ScanRunner {
  shared ??= workerScanRunner()
  return shared
}
