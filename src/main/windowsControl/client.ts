import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface, type Interface as ReadLineInterface } from 'node:readline'

interface NativeResponse<T> {
  id: string
  result?: T
  error?: { message?: string }
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
  removeAbort?: () => void
}

export interface RequestOptions {
  /** Tempo máximo desta requisição; padrão DEFAULT_REQUEST_TIMEOUT_MS. */
  timeoutMs?: number
}

/** O que iniciar: o .exe sozinho (Windows) ou intérprete + argumentos (Linux: python3 -I …). */
export interface HelperCommand {
  command: string
  args: string[]
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 45_000

export class WindowsControlClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private lines: ReadLineInterface | null = null
  private pending = new Map<string, PendingRequest>()
  private stderrTail = ''

  /**
   * `helper`: caminho do executável ou o comando completo. `alvo` entra nas
   * mensagens ("Controle do Windows…", "Controle do computador…").
   */
  constructor(
    private readonly helper: () => string | HelperCommand,
    private readonly alvo = 'Windows'
  ) {}

  async request<T>(
    method: string,
    params: Record<string, unknown> = {},
    signal?: AbortSignal,
    options: RequestOptions = {}
  ): Promise<T> {
    if (signal?.aborted) throw abortError(this.alvo)
    const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    const child = this.ensureStarted()
    const id = randomUUID()
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Controle do ${this.alvo} excedeu o tempo limite em ${method}.`))
        this.stop('O helper parou após exceder o tempo limite.')
      }, timeoutMs)
      timer.unref?.()

      const request: PendingRequest = {
        resolve: (value) => resolve(value as T),
        reject,
        timer
      }
      if (signal) {
        const onAbort = (): void => {
          this.pending.delete(id)
          clearTimeout(timer)
          reject(abortError(this.alvo))
          this.stop(`A ação do ${this.alvo} foi interrompida.`)
        }
        signal.addEventListener('abort', onAbort, { once: true })
        request.removeAbort = () => signal.removeEventListener('abort', onAbort)
      }
      this.pending.set(id, request)
      child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
        if (!error) return
        this.finish(id, error)
      })
    })
  }

  stop(reason = `Controle do ${this.alvo} desativado.`): void {
    const child = this.child
    this.child = null
    this.lines?.close()
    this.lines = null
    if (child && !child.killed) child.kill()
    const error = new Error(reason)
    for (const id of [...this.pending.keys()]) this.finish(id, error)
  }

  private ensureStarted(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed) return this.child
    const helper = this.helper()
    const { command, args } = typeof helper === 'string' ? { command: helper, args: [] } : helper
    this.stderrTail = ''
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.child = child
    this.lines = createInterface({ input: child.stdout })
    this.lines.on('line', (line) => this.handleLine(line))
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = `${this.stderrTail}${chunk}`.slice(-2_000)
    })
    child.once('error', (error) => {
      if (this.child !== child) return
      this.child = null
      this.rejectAll(error)
    })
    child.once('exit', (code) => {
      if (this.child !== child) return
      this.child = null
      if (this.pending.size === 0) return
      const detail = this.stderrTail.trim()
      this.rejectAll(
        new Error(`Helper do ${this.alvo} encerrou (código ${code ?? 'desconhecido'})${detail ? `: ${detail}` : '.'}`)
      )
    })
    return child
  }

  private handleLine(line: string): void {
    let response: NativeResponse<unknown>
    try {
      response = JSON.parse(line) as NativeResponse<unknown>
    } catch {
      return
    }
    if (!response.id || !this.pending.has(response.id)) return
    if (response.error) {
      this.finish(response.id, new Error(response.error.message || `Falha no controle do ${this.alvo}.`))
      return
    }
    this.finish(response.id, undefined, response.result)
  }

  private finish(id: string, error?: Error, result?: unknown): void {
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    clearTimeout(pending.timer)
    pending.removeAbort?.()
    if (error) pending.reject(error)
    else pending.resolve(result)
  }

  private rejectAll(error: Error): void {
    for (const id of [...this.pending.keys()]) this.finish(id, error)
  }
}

function abortError(alvo: string): Error {
  const error = new Error(`A ação do ${alvo} foi interrompida.`)
  error.name = 'AbortError'
  return error
}
