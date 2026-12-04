import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, realpath, rm } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { Transform, Writable, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { open as openZipFile, type Entry, type ZipFile } from 'yauzl'
import { BackupError } from './errors'
import { MANIFEST_PATH, README_PATH, isSafeZipPath, parseManifest, type BackupManifest, type BackupManifestItem } from './manifest'

/**
 * Lê um arquivo de backup. O arquivo é ENTRADA EXTERNA (veio de um pendrive, da
 * nuvem, de outro computador): nada do que ele diz é aceito sem conferir.
 *
 * - todo nome de entrada passa por `isSafeZipPath` (sem caminho absoluto, `..`,
 *   barra invertida nem `\0`), e link simbólico é recusado;
 * - só sai do zip o que o manifesto lista, com o tamanho e o sha256 que ele diz;
 *   arquivo a mais ou a menos é erro;
 * - o destino de cada arquivo é conferido de novo depois de resolvido: nada é
 *   gravado fora da pasta pedida, nem por cima de algo que já estava lá.
 */

/** O manifesto de um backup com centenas de milhares de anexos cabe aqui com folga. */
const MAX_MANIFEST_BYTES = 256 * 1024 * 1024

const corrupted = (cause?: unknown): BackupError =>
  new BackupError('ARQUIVO_INVALIDO', 'O arquivo de backup está corrompido ou não é um backup do Agent Code.', { cause })

const unsafe = (name: string): BackupError =>
  new BackupError('CAMINHO_INSEGURO', `O backup tem um caminho que não é permitido (${JSON.stringify(name)}) e foi recusado.`)

const diverges = (message: string): BackupError => new BackupError('CONTEUDO_DIVERGENTE', message)

/** Os erros do yauzl viram erros do backup; a checagem de nome dele é a mesma nossa, uma camada antes. */
function fromZipError(error: unknown): Error {
  if (error instanceof BackupError) return error
  // Erro do disco (o arquivo sumiu, sem permissão) não é backup corrompido; os do zlib (`Z_…`) são.
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (error instanceof Error && typeof code === 'string' && !code.startsWith('Z_')) return error
  const message = error instanceof Error ? error.message : String(error)
  const match = /^(?:invalid relative path|absolute path|invalid characters in fileName): (.*)$/s.exec(message)
  return match ? unsafe(match[1]) : corrupted(error)
}

function openZip(file: string): Promise<ZipFile> {
  return new Promise((done, fail) => {
    // strictFileNames: barra invertida no nome é erro, não é "consertada" para `/`.
    openZipFile(file, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, zip) =>
      error || !zip ? fail(fromZipError(error)) : done(zip)
    )
  })
}

/** Percorre as entradas, uma por vez; `visit` devolve `false` para parar antes do fim. */
async function walk(file: string, visit: (entry: Entry, zip: ZipFile) => Promise<boolean | void>): Promise<void> {
  const zip = await openZip(file)
  try {
    await new Promise<void>((done, fail) => {
      zip.on('error', (error) => fail(fromZipError(error)))
      zip.on('end', () => done())
      zip.on('entry', (entry: Entry) => {
        visit(entry, zip).then(
          (more) => (more === false ? done() : zip.readEntry()),
          // Quem visita já traduziu o que era do zip; o resto (disco cheio, sem permissão) sobe como veio.
          fail
        )
      })
      zip.readEntry()
    })
  } finally {
    zip.close()
  }
}

/** Confere o nome e o tipo da entrada; devolve `false` para uma pasta (que não é arquivo a extrair). */
function isFileEntry(entry: Entry): boolean {
  const name = entry.fileName
  const isDirectory = name.endsWith('/')
  if (!isSafeZipPath(isDirectory ? name.slice(0, -1) : name)) throw unsafe(name)
  // Os bits de tipo do Unix ficam na metade alta dos atributos externos.
  if (((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) {
    throw new BackupError('CAMINHO_INSEGURO', `O backup tem um link simbólico (${JSON.stringify(name)}) e foi recusado.`)
  }
  if (entry.isEncrypted()) throw corrupted()
  return !isDirectory
}

function openEntry(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((done, fail) => {
    zip.openReadStream(entry, (error, stream) => (error || !stream ? fail(fromZipError(error)) : done(stream)))
  })
}

/** Conta e faz o hash do que passa; corta o fluxo que passa do tamanho declarado (zip-bomba). */
class Meter extends Transform {
  private readonly hash = createHash('sha256')
  size = 0

  constructor(
    private readonly limit: number,
    private readonly name: string
  ) {
    super()
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null, data?: Buffer) => void): void {
    this.size += chunk.length
    if (this.size > this.limit) return callback(diverges(`"${this.name}" é maior do que o backup declara.`))
    this.hash.update(chunk)
    callback(null, chunk)
  }

  sha256(): string {
    return this.hash.digest('hex')
  }
}

const discard = (): Writable => new Writable({ write: (_chunk, _encoding, callback) => callback() })

/** Abre o zip e devolve o manifesto validado (sem conferir o conteúdo). */
export async function readBackupManifest(file: string): Promise<BackupManifest> {
  const chunks: Buffer[] = []
  let found = false
  await walk(file, async (entry, zip) => {
    if (!isFileEntry(entry) || entry.fileName !== MANIFEST_PATH) return true
    if (entry.uncompressedSize > MAX_MANIFEST_BYTES) throw corrupted()
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk)
        callback()
      }
    })
    try {
      await pipeline(await openEntry(zip, entry), new Meter(MAX_MANIFEST_BYTES, MANIFEST_PATH), sink)
    } catch (error) {
      throw fromZipError(error)
    }
    found = true
    return false
  })
  if (!found) throw new BackupError('ARQUIVO_INVALIDO', 'Este arquivo não é um backup do Agent Code.')
  return parseManifest(Buffer.concat(chunks))
}

/** A pasta de destino resolvida de verdade, e o caminho de um item dentro dela. */
async function targetOf(root: string, zipPath: string): Promise<string> {
  const target = resolve(root, ...zipPath.split('/'))
  if (!target.startsWith(root + sep)) throw unsafe(zipPath)
  const parent = dirname(target)
  await mkdir(parent, { recursive: true })
  // Uma pasta do caminho que seja link (já existia no destino) levaria a gravação para fora.
  const real = await realpath(parent)
  if (real !== root && !real.startsWith(root + sep)) throw unsafe(zipPath)
  return target
}

export interface BackupReadResult {
  manifest: BackupManifest
  /** Os itens conferidos (e, na extração, gravados). */
  items: BackupManifestItem[]
}

async function consume(file: string, destDir: string | null, only?: (item: BackupManifestItem) => boolean): Promise<BackupReadResult> {
  const manifest = await readBackupManifest(file)
  const listed = new Map<string, BackupManifestItem>()
  for (const item of manifest.items) {
    if (listed.has(item.path) || item.path === MANIFEST_PATH || item.path === README_PATH) throw corrupted()
    listed.set(item.path, item)
  }
  const wanted = new Set(manifest.items.filter((item) => !only || only(item)).map((item) => item.path))
  let root: string | null = null
  if (destDir !== null) {
    await mkdir(destDir, { recursive: true })
    root = await realpath(destDir)
  }
  const seen = new Set<string>()
  const done: BackupManifestItem[] = []
  await walk(file, async (entry, zip) => {
    if (!isFileEntry(entry)) return
    const name = entry.fileName
    if (seen.has(name)) throw corrupted()
    seen.add(name)
    if (name === MANIFEST_PATH || name === README_PATH) return
    const item = listed.get(name)
    if (!item) throw diverges(`O arquivo "${name}" está no backup mas não no manifesto dele.`)
    if (!wanted.has(name)) return
    if (entry.uncompressedSize !== item.size) throw diverges(`"${name}" não tem o tamanho que o backup declara.`)
    const meter = new Meter(item.size, name)
    const target = root === null ? null : await targetOf(root, name)
    const source = await openEntry(zip, entry)
    const write: { error?: NodeJS.ErrnoException } = {}
    // 'wx': nunca por cima de um arquivo (nem de um link) que já estava no destino.
    const out = target === null ? discard() : createWriteStream(target, { flags: 'wx' })
    out.once('error', (error: NodeJS.ErrnoException) => {
      write.error = error
    })
    try {
      await pipeline(source, meter, out)
      if (meter.size !== item.size || meter.sha256() !== item.sha256) {
        throw diverges(`"${name}" não bate com o que o backup declara: o arquivo está corrompido.`)
      }
    } catch (error) {
      // O arquivo que já estava no destino não é desta extração: não se apaga.
      if (target !== null && write.error?.code !== 'EEXIST') await rm(target, { force: true }).catch(() => undefined)
      // Falha de gravação (disco cheio, arquivo já existe) não é backup corrompido: sobe como veio.
      throw write.error ?? fromZipError(error)
    }
    done.push(item)
  })
  const missing = [...wanted].find((path) => !seen.has(path))
  if (missing !== undefined) throw diverges(`O backup declara "${missing}", mas o arquivo não está dentro dele.`)
  return { manifest, items: done }
}

/**
 * Confere o backup inteiro sem gravar nada: o tamanho e o sha256 de todo item,
 * e que o zip e o manifesto listam exatamente os mesmos arquivos.
 */
export function verifyBackup(file: string): Promise<BackupReadResult> {
  return consume(file, null)
}

/**
 * Extrai para `destDir` (criada se não existir) os itens do manifesto — todos,
 * ou só os que `only` aceitar — conferindo cada um enquanto grava. Uma falha
 * interrompe na hora; o que já saiu fica em `destDir` para quem chamou apagar.
 */
export function extractBackup(
  file: string,
  destDir: string,
  options: { only?: (item: BackupManifestItem) => boolean } = {}
): Promise<BackupReadResult> {
  return consume(file, destDir, options.only)
}
