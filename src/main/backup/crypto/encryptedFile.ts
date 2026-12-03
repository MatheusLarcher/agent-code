import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { open, rename, rm, type FileHandle } from 'node:fs/promises'
import { z } from 'zod'
import { deriveKeyAsync, SCRYPT_PARAMS, type PassphraseKey } from '../../memory/vaultPassphrase'

/**
 * Backup protegido por senha: o MESMO .zip, cifrado inteiro (`….zip.acenc`).
 *
 * A chave é a da senha do backup (a frase-senha do cofre), que este PC já guarda
 * derivada — por isso cifrar não pede nada ao usuário. Para abrir, a senha
 * digitada é derivada com o sal e os parâmetros que estão no CABEÇALHO do
 * arquivo: um backup feito com uma senha antiga continua abrindo com ela.
 *
 * Layout (tudo em claro até os blocos):
 *
 *   magia ASCII | uint32 BE (tamanho do cabeçalho) | cabeçalho JSON | SHA-256 dos três | blocos
 *
 * - O SHA-256 em claro só distingue "arquivo estragado" de "senha errada" quando
 *   um byte do cabeçalho se perde; quem autentica o cabeçalho é o AAD dos blocos.
 * - Cada bloco é um AES-256-GCM próprio: `texto cifrado | tag (16)`. Nonce =
 *   prefixo aleatório do arquivo + número do bloco. AAD = hash do cabeçalho +
 *   número do bloco + marca de último bloco. Truncar, trocar blocos de lugar ou
 *   mexer no cabeçalho quebra a autenticação.
 * - Só o último bloco pode ser menor que `chunkBytes`; arquivo vazio = um bloco
 *   final vazio.
 * - A chave que cifra é derivada (HKDF) da chave da senha + o prefixo do arquivo:
 *   a chave da senha também embrulha o cofre (vaultPassphrase.ts), e usar a mesma
 *   chave AES nos dois lugares e em todos os backups gastaria o limite de nonces
 *   do GCM. `check` é outra derivação da mesma chave: acusa senha errada antes de
 *   ler o primeiro bloco.
 */

export const ENCRYPTED_EXTENSION = '.acenc'

const MAGIC = Buffer.from('AGENTCODE-BACKUP-CIFRADO\n', 'ascii')
const FORMAT = 'agent-code-backup-cifrado'
const VERSION = 1
const CHUNK_BYTES = 1024 * 1024
const TAG_BYTES = 16
const NONCE_PREFIX_BYTES = 8
const CHECK_BYTES = 16
const DIGEST_BYTES = 32
const INFO_CIPHER = `${FORMAT}/v1/cifra`
const INFO_CHECK = `${FORMAT}/v1/verificacao`

// Tetos do que se aceita de um cabeçalho: o arquivo é entrada externa, e sem
// eles um arquivo forjado faria o app alocar gigabytes (scrypt ou bloco).
const MAX_HEADER_BYTES = 4096
const MAX_CHUNK_BYTES = 16 * 1024 * 1024
const MAX_SCRYPT_BYTES = 512 * 1024 * 1024
const MAX_BLOCKS = 2 ** 32

export type EncryptedBackupErrorCode = 'SENHA_INCORRETA' | 'ARQUIVO_CORROMPIDO' | 'VERSAO_NAO_SUPORTADA' | 'CANCELADO'

const MESSAGES: Record<EncryptedBackupErrorCode, string> = {
  SENHA_INCORRETA: 'Senha incorreta.',
  ARQUIVO_CORROMPIDO: 'O arquivo de backup está incompleto ou foi alterado.',
  VERSAO_NAO_SUPORTADA: 'Este backup foi feito por uma versão mais nova do Agent Code. Atualize o app para restaurar.',
  CANCELADO: 'Operação cancelada.'
}

/** Falha esperada de um backup cifrado; a mensagem já é a que a tela mostra. */
export class EncryptedBackupError extends Error {
  readonly code: EncryptedBackupErrorCode
  constructor(code: EncryptedBackupErrorCode) {
    super(MESSAGES[code])
    this.name = 'EncryptedBackupError'
    this.code = code
  }
}

const base64Bytes = (min: number, max: number): z.ZodType<string> =>
  z.string().max(128).refine((text) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false
    const bytes = Buffer.from(text, 'base64').length
    return bytes >= min && bytes <= max
  })

const HeaderSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  kdf: z
    .object({
      name: z.literal('scrypt'),
      N: z.number().int().min(2 ** 10).max(2 ** 20).refine((n) => (n & (n - 1)) === 0),
      r: z.number().int().min(1).max(32),
      p: z.number().int().min(1).max(4),
      salt: base64Bytes(8, 64)
    })
    .refine((kdf) => 128 * kdf.N * kdf.r <= MAX_SCRYPT_BYTES),
  cipher: z.literal('aes-256-gcm'),
  chunkBytes: z.number().int().min(1).max(MAX_CHUNK_BYTES),
  nonce: base64Bytes(NONCE_PREFIX_BYTES, NONCE_PREFIX_BYTES),
  check: base64Bytes(CHECK_BYTES, CHECK_BYTES)
})

export type EncryptedHeader = z.infer<typeof HeaderSchema>

const corrupted = (): EncryptedBackupError => new EncryptedBackupError('ARQUIVO_CORROMPIDO')

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new EncryptedBackupError('CANCELADO')
}

/** Lê até encher o buffer ou acabar o arquivo; devolve quantos bytes vieram. */
async function fill(input: FileHandle, buffer: Buffer): Promise<number> {
  let total = 0
  while (total < buffer.length) {
    const { bytesRead } = await input.read(buffer, total, buffer.length - total, null)
    if (bytesRead === 0) break
    total += bytesRead
  }
  return total
}

async function readUpTo(input: FileHandle, bytes: number): Promise<Buffer> {
  const buffer = Buffer.alloc(bytes)
  return buffer.subarray(0, await fill(input, buffer))
}

/** Espera cada gravação terminar antes de ler mais: é o que segura a memória. */
async function writeAll(output: FileHandle, data: Buffer): Promise<void> {
  let offset = 0
  while (offset < data.length) {
    const { bytesWritten } = await output.write(data, offset, data.length - offset, null)
    offset += bytesWritten
  }
}

interface Prefix {
  header: EncryptedHeader
  /** SHA-256 de magia + tamanho + cabeçalho: entra no AAD de todos os blocos. */
  digest: Buffer
}

const prefixDigest = (length: Buffer, json: Buffer): Buffer => createHash('sha256').update(MAGIC).update(length).update(json).digest()

/** `null` = a magia não bate (não é um backup cifrado do app). */
async function readPrefix(input: FileHandle): Promise<Prefix | null> {
  if (!(await readUpTo(input, MAGIC.length)).equals(MAGIC)) return null
  const length = await readUpTo(input, 4)
  if (length.length < 4) throw corrupted()
  const headerBytes = length.readUInt32BE(0)
  if (headerBytes === 0 || headerBytes > MAX_HEADER_BYTES) throw corrupted()
  const json = await readUpTo(input, headerBytes)
  if (json.length < headerBytes) throw corrupted()
  let raw: unknown
  try {
    raw = JSON.parse(json.toString('utf8'))
  } catch {
    throw corrupted()
  }
  // A versão vem antes de qualquer outra conferência: um formato futuro pode
  // mudar o resto, e o usuário precisa ouvir "atualize o app", não "corrompido".
  const { format, version } = (raw ?? {}) as { format?: unknown; version?: unknown }
  if (format === FORMAT && typeof version === 'number' && version > VERSION) throw new EncryptedBackupError('VERSAO_NAO_SUPORTADA')
  const digest = prefixDigest(length, json)
  if (!(await readUpTo(input, DIGEST_BYTES)).equals(digest)) throw corrupted()
  const parsed = HeaderSchema.safeParse(raw)
  if (!parsed.success) throw corrupted()
  return { header: parsed.data, digest }
}

const cipherKeyFor = (key: Buffer, noncePrefix: Buffer): Buffer => Buffer.from(hkdfSync('sha256', key, noncePrefix, INFO_CIPHER, 32))
const keyCheck = (key: Buffer): Buffer => Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), INFO_CHECK, CHECK_BYTES))

function nonceFor(prefix: Buffer, index: number): Buffer {
  const nonce = Buffer.alloc(NONCE_PREFIX_BYTES + 4)
  prefix.copy(nonce)
  nonce.writeUInt32BE(index, NONCE_PREFIX_BYTES)
  return nonce
}

function aadFor(digest: Buffer, index: number, final: boolean): Buffer {
  const aad = Buffer.alloc(DIGEST_BYTES + 5)
  digest.copy(aad)
  aad.writeUInt32BE(index, DIGEST_BYTES)
  aad[DIGEST_BYTES + 4] = final ? 1 : 0
  return aad
}

/**
 * Entrega o arquivo em blocos de `blockBytes`, dizendo qual é o último. Lê um
 * bloco à frente para saber: só o último pode vir menor (ou vazio, se o arquivo
 * inteiro é vazio). Nunca há mais de dois blocos na memória.
 */
async function eachBlock(
  input: FileHandle,
  blockBytes: number,
  signal: AbortSignal | undefined,
  handle: (block: Buffer, index: number, final: boolean) => Promise<void>
): Promise<void> {
  let current = Buffer.allocUnsafe(blockBytes)
  let next = Buffer.allocUnsafe(blockBytes)
  let currentBytes = await fill(input, current)
  for (let index = 0; ; index++) {
    throwIfCancelled(signal)
    if (index >= MAX_BLOCKS) throw new RangeError('Arquivo grande demais para o backup cifrado.')
    const nextBytes = currentBytes === blockBytes ? await fill(input, next) : 0
    const final = nextBytes === 0
    await handle(current.subarray(0, currentBytes), index, final)
    if (final) return
    ;[current, next] = [next, current]
    currentBytes = nextBytes
  }
}

/**
 * Abre a origem, grava em `destino.partial` e só renomeia no fim. Em qualquer
 * falha ou cancelamento o parcial some: um `.zip` pela metade com o nome final
 * seria tomado por um backup bom.
 */
async function transform(
  source: string,
  target: string,
  signal: AbortSignal | undefined,
  body: (input: FileHandle, openOutput: () => Promise<FileHandle>) => Promise<void>
): Promise<void> {
  const partial = `${target}.partial`
  let input: FileHandle | null = null
  let output: FileHandle | null = null
  let created = false
  try {
    throwIfCancelled(signal)
    input = await open(source, 'r')
    await body(input, async () => {
      output = await open(partial, 'w', 0o600)
      created = true
      return output
    })
    const written = output as FileHandle | null
    if (!written) throw new Error('Nada foi gravado.')
    await written.sync()
    await written.close()
    output = null
    await rename(partial, target)
  } catch (error) {
    await (output as FileHandle | null)?.close().catch(() => undefined)
    if (created) await rm(partial, { force: true }).catch(() => undefined)
    throw error
  } finally {
    await input?.close().catch(() => undefined)
  }
}

/**
 * Cifra `source` em `target` com a chave da senha do backup guardada neste PC.
 * `options.chunkBytes` existe para os testes não gerarem megabytes.
 *
 * O cabeçalho declara os parâmetros ATUAIS do scrypt: é com eles que a chave
 * guardada foi derivada. Se um dia mudarem, a chave guardada precisa carregar os
 * seus — senão a senha digitada na restauração não chega à mesma chave.
 */
export async function encryptFile(
  source: string,
  target: string,
  key: PassphraseKey,
  signal?: AbortSignal,
  options: { chunkBytes?: number } = {}
): Promise<void> {
  const chunkBytes = options.chunkBytes ?? CHUNK_BYTES
  if (key.key.length !== 32) throw new TypeError('A chave do backup precisa ter 32 bytes.')
  if (!Number.isInteger(chunkBytes) || chunkBytes < 1 || chunkBytes > MAX_CHUNK_BYTES) throw new RangeError('Tamanho de bloco inválido.')
  const noncePrefix = randomBytes(NONCE_PREFIX_BYTES)
  const header: EncryptedHeader = {
    format: FORMAT,
    version: VERSION,
    kdf: { name: 'scrypt', N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, salt: key.salt },
    cipher: 'aes-256-gcm',
    chunkBytes,
    nonce: noncePrefix.toString('base64'),
    check: keyCheck(key.key).toString('base64')
  }
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(json.length)
  const digest = prefixDigest(length, json)
  const cipherKey = cipherKeyFor(key.key, noncePrefix)
  await transform(source, target, signal, async (input, openOutput) => {
    const output = await openOutput()
    await writeAll(output, Buffer.concat([MAGIC, length, json, digest]))
    await eachBlock(input, chunkBytes, signal, async (plain, index, final) => {
      const cipher = createCipheriv('aes-256-gcm', cipherKey, nonceFor(noncePrefix, index), { authTagLength: TAG_BYTES })
      cipher.setAAD(aadFor(digest, index, final))
      await writeAll(output, Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]))
    })
  })
}

async function decrypt(
  source: string,
  target: string,
  signal: AbortSignal | undefined,
  keyFor: (header: EncryptedHeader) => Promise<Buffer>
): Promise<void> {
  await transform(source, target, signal, async (input, openOutput) => {
    const prefix = await readPrefix(input)
    if (!prefix) throw corrupted()
    const { header, digest } = prefix
    const key = await keyFor(header)
    throwIfCancelled(signal)
    // Senha errada aparece aqui, antes de criar a saída e de ler qualquer bloco.
    if (key.length !== 32 || !timingSafeEqual(keyCheck(key), Buffer.from(header.check, 'base64'))) throw new EncryptedBackupError('SENHA_INCORRETA')
    const noncePrefix = Buffer.from(header.nonce, 'base64')
    const cipherKey = cipherKeyFor(key, noncePrefix)
    const output = await openOutput()
    await eachBlock(input, header.chunkBytes + TAG_BYTES, signal, async (block, index, final) => {
      if (block.length < TAG_BYTES) throw corrupted()
      const split = block.length - TAG_BYTES
      const decipher = createDecipheriv('aes-256-gcm', cipherKey, nonceFor(noncePrefix, index), { authTagLength: TAG_BYTES })
      decipher.setAAD(aadFor(digest, index, final))
      decipher.setAuthTag(block.subarray(split))
      let plain: Buffer
      try {
        // `final()` é quem confere a tag: nada do bloco é gravado antes disso.
        plain = Buffer.concat([decipher.update(block.subarray(0, split)), decipher.final()])
      } catch {
        throw corrupted()
      }
      await writeAll(output, plain)
    })
  })
}

/** Decifra com a senha digitada (restauração): sal e parâmetros vêm do cabeçalho. */
export function decryptFile(source: string, target: string, passphrase: string, signal?: AbortSignal): Promise<void> {
  return decrypt(source, target, signal, async (header) => (await deriveKeyAsync(passphrase, header.kdf.salt, header.kdf)).key)
}

/**
 * Decifra com uma chave já derivada — a deste PC, quando o sal do cabeçalho é o
 * mesmo da chave guardada. Chave que não é a do arquivo dá SENHA_INCORRETA.
 */
export function decryptFileWithKey(source: string, target: string, key: Buffer, signal?: AbortSignal): Promise<void> {
  return decrypt(source, target, signal, async () => key)
}

/**
 * O cabeçalho em claro. `null` = não é um backup cifrado do app. Lança
 * ARQUIVO_CORROMPIDO / VERSAO_NAO_SUPORTADA quando a magia bate e o resto não.
 */
export async function readEncryptedHeader(file: string): Promise<EncryptedHeader | null> {
  const input = await open(file, 'r')
  try {
    return (await readPrefix(input))?.header ?? null
  } finally {
    await input.close()
  }
}

/** Pela magia, não pela extensão: o usuário pode ter renomeado o arquivo. */
export async function isEncryptedBackup(file: string): Promise<boolean> {
  const input = await open(file, 'r')
  try {
    return (await readUpTo(input, MAGIC.length)).equals(MAGIC)
  } finally {
    await input.close()
  }
}
