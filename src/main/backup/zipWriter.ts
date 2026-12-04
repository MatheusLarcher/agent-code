import { createHash } from 'node:crypto'
import { constants, createWriteStream, type WriteStream } from 'node:fs'
import { lstat, open, rm, stat } from 'node:fs/promises'
import { Transform } from 'node:stream'
import { ZipFile } from 'yazl'
import { BackupError, cancelled } from './errors'
import { isSafeZipPath } from './manifest'

/**
 * Escreve um zip comum (abre no explorador de arquivos) em fluxo: nenhum
 * arquivo é carregado inteiro na memória, e o tamanho e o sha256 de cada
 * entrada saem da MESMA leitura que vai para o zip — o manifesto descreve
 * exatamente os bytes gravados, mesmo que o arquivo de origem mude logo depois.
 */

/** Data fixa em toda entrada: a hora do backup não vira ruído dentro do zip. */
const ZIP_MTIME = new Date(1980, 0, 1)
const FILE_MODE = 0o100644
/**
 * O tamanho só é conhecido no fim da leitura, e o yazl decide o ZIP64 no
 * começo: acima disto a entrada já nasce em ZIP64 (custa 20 bytes) e continua
 * válida se passar de 4 GB.
 */
const ZIP64_FROM_BYTES = 1024 * 1024 * 1024

function linkError(zipPath: string): Error {
  return Object.assign(new Error(`link simbólico não entra no backup: ${zipPath}`), { code: 'ELOOP' })
}

export interface ZipEntryInfo {
  path: string
  size: number
  sha256: string
}

export class ZipWriter {
  private readonly zip = new ZipFile()
  private readonly out: WriteStream
  private readonly closed: Promise<void>
  private readonly paths = new Set<string>()
  private failure: Error | null = null
  /** A leitura em curso: uma falha do zip (ou o cancelamento) a interrompe. */
  private current: ((error: Error) => void) | null = null
  private readonly onAbort = (): void => this.fail(cancelled())

  constructor(
    readonly file: string,
    private readonly signal?: AbortSignal
  ) {
    // 'wx': nunca escreve por cima de um arquivo que já estava lá.
    this.out = createWriteStream(file, { flags: 'wx' })
    this.closed = new Promise((resolve) => this.out.once('close', () => resolve()))
    this.out.on('error', (error) => this.fail(error))
    this.zip.on('error', (error: Error) => this.fail(error))
    this.zip.outputStream.pipe(this.out)
    if (signal?.aborted) this.onAbort()
    else signal?.addEventListener('abort', this.onAbort, { once: true })
  }

  /** Uma falha (ou o cancelamento) já derrubou este zip. */
  get failed(): boolean {
    return this.failure !== null
  }

  addBuffer(data: Buffer, zipPath: string): ZipEntryInfo {
    this.claim(zipPath)
    this.zip.addBuffer(data, zipPath, { mtime: ZIP_MTIME, mode: FILE_MODE })
    return { path: zipPath, size: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  }

  /**
   * Um arquivo do disco. Rejeita ANTES de tocar no zip quando o arquivo não
   * abre (sumiu, é link simbólico, sem permissão): quem chama pode pular e
   * seguir. Uma falha no meio da leitura derruba o zip inteiro (`failed`).
   */
  async addFile(absPath: string, zipPath: string, options: { compress?: boolean } = {}): Promise<ZipEntryInfo> {
    this.check(zipPath)
    // No Windows não existe O_NOFOLLOW: o lstat recusa o link (e a junção) antes de abrir,
    // e o arquivo aberto tem que ser o mesmo que o lstat viu (nada trocado no meio).
    const seen = await lstat(absPath)
    if (seen.isSymbolicLink()) throw linkError(zipPath)
    // O_NOFOLLOW (onde existe): um link posto no lugar entre a listagem e a leitura não é seguido.
    const handle = await open(absPath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    let expected: number
    try {
      const info = await handle.stat()
      if (info.dev !== seen.dev || info.ino !== seen.ino) throw linkError(zipPath)
      if (!info.isFile()) throw Object.assign(new Error(`não é um arquivo comum: ${zipPath}`), { code: 'EINVAL' })
      expected = info.size
      this.assertUsable()
    } catch (error) {
      await handle.close().catch(() => undefined)
      throw error
    }
    this.claim(zipPath)
    return new Promise<ZipEntryInfo>((resolve, reject) => {
      const hash = createHash('sha256')
      let size = 0
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          hash.update(chunk)
          size += chunk.length
          callback(null, chunk)
        }
      })
      const source = handle.createReadStream()
      this.current = (error) => {
        source.destroy()
        meter.destroy()
        reject(error)
      }
      // O yazl não escuta erro do fluxo que recebe: sem isto, uma falha de leitura travaria o zip para sempre.
      source.once('error', (error) => this.fail(error))
      meter.once('end', () => {
        this.current = null
        resolve({ path: zipPath, size, sha256: hash.digest('hex') })
      })
      source.pipe(meter)
      this.zip.addReadStream(meter, zipPath, {
        mtime: ZIP_MTIME,
        mode: FILE_MODE,
        compress: options.compress ?? true,
        forceZip64Format: expected >= ZIP64_FROM_BYTES
      })
    })
  }

  /** Fecha o zip e devolve o tamanho final. */
  async finish(): Promise<number> {
    this.assertUsable()
    this.zip.end()
    await this.closed
    this.signal?.removeEventListener('abort', this.onAbort)
    if (this.failure) throw this.failure
    return (await stat(this.file)).size
  }

  /** Desiste: fecha e apaga o arquivo pela metade. */
  async discard(): Promise<void> {
    this.fail(new Error('zip descartado'))
    await this.closed
    this.signal?.removeEventListener('abort', this.onAbort)
    // EEXIST: o arquivo já estava lá antes deste zip e não é dele para apagar.
    if ((this.failure as NodeJS.ErrnoException | null)?.code === 'EEXIST') return
    await rm(this.file, { force: true }).catch(() => undefined)
  }

  private assertUsable(): void {
    if (this.failure) throw this.failure
  }

  private check(zipPath: string): void {
    this.assertUsable()
    if (!isSafeZipPath(zipPath)) throw new BackupError('CAMINHO_INSEGURO', `Caminho inválido dentro do backup: ${zipPath}`)
    if (this.paths.has(zipPath)) throw new BackupError('ARQUIVO_INVALIDO', `Entrada repetida dentro do backup: ${zipPath}`)
  }

  private claim(zipPath: string): void {
    this.check(zipPath)
    this.paths.add(zipPath)
  }

  private fail(error: Error): void {
    if (this.failure) return
    this.failure = error
    const current = this.current
    this.current = null
    current?.(error)
    this.zip.outputStream.unpipe(this.out)
    this.out.destroy()
  }
}
