/**
 * Lado do processo principal do cálculo de embeddings (embedWorker.ts).
 *
 * Carregar o transformers.js/onnxruntime e rodar o modelo na thread principal
 * congelava a janela a cada envio (medido: 2 s carregando a biblioteca no 1º
 * envio e 0,5–2,4 s por cálculo). Aqui o cálculo vai para outro processo
 * (utilityProcess no app; worker_threads em Node puro), sobe sob demanda, é
 * recriado se morrer e é liberado depois de um tempo parado. Sem o bundle do
 * worker (testes, scripts), calcula na própria thread.
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EMBED_BATCH, embedTexts } from './embedCore'
import type { EmbedReply, EmbedRequest } from './embedProtocol'

export interface EmbedHost {
  /** Um vetor por texto, na mesma ordem. */
  embed(model: string, texts: string[], cacheDir?: string): Promise<number[][]>
  stop(): void
  /** Há um processo de cálculo de pé. */
  running(): boolean
}

export interface EmbedHostOptions {
  /** Caminho do embedWorker.js; `null` calcula na própria thread. Padrão: irmão do bundle do main. */
  workerPath?: string | null
  /** Tempo parado até liberar o processo (e a memória do modelo). */
  idleMs?: number
  inline?: (model: string, texts: string[], cacheDir?: string) => Promise<number[][]>
}

const WORKER_FILE = 'embedWorker.js'
const IDLE_MS = 10 * 60_000

function workerPath(): string | null {
  try {
    const here = dirname(fileURLToPath(import.meta.url))
    return [join(here, WORKER_FILE), join(here, '..', WORKER_FILE)].find((path) => existsSync(path)) ?? null
  } catch {
    return null
  }
}

interface Pending {
  resolve(vectors: number[][]): void
  reject(error: Error): void
}

interface Channel {
  pending: Map<number, Pending>
  post(msg: EmbedRequest): void
  kill(): void
  /** Em Node puro, segura o processo vivo só enquanto há pedido em voo. */
  hold(active: boolean): void
}

const isVectors = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((v) => Array.isArray(v) && v.every((x) => typeof x === 'number'))

export function createEmbedHost(opts: EmbedHostOptions = {}): EmbedHost {
  const path = opts.workerPath === undefined ? workerPath() : opts.workerPath
  const inline = opts.inline ?? embedTexts
  const idleMs = opts.idleMs ?? IDLE_MS
  let channel: Promise<Channel> | null = null
  let live: Channel | null = null
  let nextId = 1
  let busy = 0
  let idleTimer: ReturnType<typeof setTimeout> | null = null

  const lost = (ch: Channel, reason: string): void => {
    if (live === ch) {
      live = null
      channel = null
    }
    for (const p of ch.pending.values()) p.reject(new Error(`O cálculo de sentido parou (${reason}).`))
    ch.pending.clear()
  }

  const onReply = (pending: Map<number, Pending>, reply: EmbedReply): void => {
    const p = pending.get(reply?.id)
    if (!p) return
    pending.delete(reply.id)
    if (typeof reply.error === 'string') p.reject(new Error(reply.error))
    else if (!isVectors(reply.vectors)) p.reject(new Error('o cálculo de sentido devolveu uma resposta inválida'))
    else p.resolve(reply.vectors)
  }

  async function spawn(file: string): Promise<Channel> {
    const pending = new Map<number, Pending>()
    let ch: Channel
    if (process.versions.electron && (process as { type?: string }).type === 'browser') {
      const { utilityProcess } = await import('electron')
      const child = utilityProcess.fork(file, [], { serviceName: 'Agent Code Sentido', stdio: 'inherit' })
      ch = { pending, post: (m) => child.postMessage(m), kill: () => void child.kill(), hold: () => undefined }
      child.on('message', (m: EmbedReply) => onReply(pending, m))
      child.on('exit', (code) => lost(ch, `código ${code}`))
    } else {
      const { Worker } = await import('node:worker_threads')
      const worker = new Worker(file)
      worker.unref()
      ch = {
        pending,
        post: (m) => worker.postMessage(m),
        kill: () => void worker.terminate(),
        hold: (active) => (active ? worker.ref() : worker.unref())
      }
      worker.on('message', (m: EmbedReply) => onReply(pending, m))
      worker.on('error', (e) => lost(ch, e.message))
      worker.on('exit', (code) => lost(ch, `código ${code}`))
    }
    live = ch
    return ch
  }

  function getChannel(file: string): Promise<Channel> {
    if (!channel) {
      const created = spawn(file)
      channel = created
      created.catch(() => {
        if (channel === created) channel = null
      })
    }
    return channel
  }

  function send(ch: Channel, msg: Omit<EmbedRequest, 'id'>): Promise<number[][]> {
    const id = nextId++
    return new Promise<number[][]>((resolve, reject) => {
      ch.pending.set(id, { resolve, reject })
      ch.hold(true)
      ch.post({ ...msg, id })
    }).finally(() => {
      if (ch.pending.size === 0) ch.hold(false)
    })
  }

  const release = (): void => {
    const ch = live
    channel = null
    live = null
    ch?.kill()
  }

  const armIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = null
    if (busy > 0 || !live) return
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (busy === 0) release()
    }, idleMs)
    idleTimer.unref?.()
  }

  return {
    async embed(model, texts, cacheDir) {
      if (texts.length === 0) return []
      if (!path) return inline(model, texts, cacheDir)
      const out: number[][] = []
      busy++
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = null
      try {
        // Lote a lote: cada resposta é pequena e o processo principal nunca desserializa milhares de vetores de uma vez.
        for (let i = 0; i < texts.length; i += EMBED_BATCH) {
          const batch = texts.slice(i, i + EMBED_BATCH)
          const vectors = await send(await getChannel(path), { model, texts: batch, cacheDir })
          if (vectors.length !== batch.length) throw new Error(`o cálculo de sentido devolveu ${vectors.length} vetores para ${batch.length} textos`)
          out.push(...vectors)
        }
        return out
      } finally {
        busy--
        armIdle()
      }
    },
    stop() {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = null
      release()
    },
    running: () => live !== null
  }
}

let shared: EmbedHost | null = null

/** O hospedeiro do processo: processo separado quando o bundle existe, senão na própria thread. */
export function embedHost(): EmbedHost {
  shared ??= createEmbedHost()
  return shared
}

/** Libera o processo de cálculo (encerramento do app). */
export function stopEmbedHost(): void {
  shared?.stop()
}
