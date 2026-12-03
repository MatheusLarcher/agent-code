// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deriveKey, SCRYPT_PARAMS, type PassphraseKey } from '../../memory/vaultPassphrase'
import {
  decryptFile,
  decryptFileWithKey,
  encryptFile,
  ENCRYPTED_EXTENSION,
  EncryptedBackupError,
  isEncryptedBackup,
  readEncryptedHeader
} from './encryptedFile'

const SENHA = 'senha-do-backup-de-teste'
const MAGIC = Buffer.from('AGENTCODE-BACKUP-CIFRADO\n', 'ascii')
/** Bloco pequeno: os casos de vários blocos não precisam de megabytes. */
const CHUNK = 64
const BLOCK = CHUNK + 16

let root: string
let key: PassphraseKey

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-code-backup-cifrado-'))
  // Uma derivação só (o scrypt real custa ~1 s); os testes reutilizam a chave.
  key = deriveKey(SENHA)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Cifra `plain` numa pasta só deste caso e devolve os caminhos. */
async function sealed(plain: Buffer, chunkBytes = CHUNK): Promise<{ dir: string; enc: string; out: string }> {
  const base = mkdtempSync(join(root, 'caso-'))
  const source = join(base, 'backup.zip')
  writeFileSync(source, plain)
  const enc = `${source}${ENCRYPTED_EXTENSION}`
  await encryptFile(source, enc, key, undefined, { chunkBytes })
  return { dir: base, enc, out: join(base, 'aberto.zip') }
}

/** Onde os blocos começam: magia + tamanho + cabeçalho + SHA-256. */
function bodyOffset(file: Buffer): number {
  return MAGIC.length + 4 + file.readUInt32BE(MAGIC.length) + 32
}

/** Reescreve o cabeçalho com o SHA-256 em claro certo — como faria quem forja o arquivo. */
function withHeader(file: Buffer, change: (header: Record<string, any>) => void): Buffer {
  const length = file.readUInt32BE(MAGIC.length)
  const header = JSON.parse(file.subarray(MAGIC.length + 4, MAGIC.length + 4 + length).toString('utf8'))
  change(header)
  const json = Buffer.from(JSON.stringify(header), 'utf8')
  const size = Buffer.alloc(4)
  size.writeUInt32BE(json.length)
  const digest = createHash('sha256').update(MAGIC).update(size).update(json).digest()
  return Buffer.concat([MAGIC, size, json, digest, file.subarray(bodyOffset(file))])
}

async function failure(run: Promise<unknown>): Promise<EncryptedBackupError> {
  const error = await run.then(
    () => null,
    (caught: unknown) => caught
  )
  expect(error).toBeInstanceOf(EncryptedBackupError)
  return error as EncryptedBackupError
}

/** Recusado com o código esperado e sem deixar saída (nem parcial) para trás. */
async function refused(enc: string, out: string, code: string): Promise<EncryptedBackupError> {
  const error = await failure(decryptFileWithKey(enc, out, key.key))
  expect(error.code).toBe(code)
  expect(existsSync(out)).toBe(false)
  expect(existsSync(`${out}.partial`)).toBe(false)
  return error
}

describe('backup cifrado por senha — ida e volta', () => {
  it.each([
    ['vazio', 0],
    ['10 bytes', 10],
    ['exatamente 1 bloco', CHUNK],
    ['exatamente 2 blocos', CHUNK * 2],
    ['3,5 blocos', CHUNK * 3 + CHUNK / 2]
  ])('%s volta byte a byte igual', async (_nome, bytes) => {
    const plain = randomBytes(bytes)
    const { enc, out } = await sealed(plain)
    await decryptFileWithKey(enc, out, key.key)
    expect(readFileSync(out).equals(plain)).toBe(true)
    expect(existsSync(`${enc}.partial`)).toBe(false)
    // Só o último bloco é menor: o tamanho do arquivo cifrado é previsível.
    const blocks = Math.max(1, Math.ceil(bytes / CHUNK))
    const file = readFileSync(enc)
    expect(file.length - bodyOffset(file)).toBe(bytes + blocks * 16)
  })

  it('abre com a senha digitada, derivando pelo sal e pelos parâmetros do cabeçalho', async () => {
    const plain = randomBytes(CHUNK * 2 + 7)
    const { enc, out } = await sealed(plain)
    await decryptFile(enc, out, SENHA)
    expect(readFileSync(out).equals(plain)).toBe(true)
  })

  it('usa blocos de 1 MiB quando ninguém pede outro tamanho', async () => {
    const dir = mkdtempSync(join(root, 'padrao-'))
    const source = join(dir, 'backup.zip')
    const plain = randomBytes(1024 * 1024 + 10)
    writeFileSync(source, plain)
    await encryptFile(source, `${source}.acenc`, key)
    expect((await readEncryptedHeader(`${source}.acenc`))?.chunkBytes).toBe(1024 * 1024)
    await decryptFileWithKey(`${source}.acenc`, join(dir, 'aberto.zip'), key.key)
    expect(readFileSync(join(dir, 'aberto.zip')).equals(plain)).toBe(true)
  })

  it('o cabeçalho em claro traz formato, versão, scrypt, sal e tamanho do bloco — e nada do conteúdo', async () => {
    const plain = Buffer.from('conteudo-que-nao-pode-aparecer-em-claro'.repeat(4), 'utf8')
    const { enc } = await sealed(plain)
    expect(await readEncryptedHeader(enc)).toMatchObject({
      format: 'agent-code-backup-cifrado',
      version: 1,
      kdf: { name: 'scrypt', N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, salt: key.salt },
      cipher: 'aes-256-gcm',
      chunkBytes: CHUNK
    })
    expect(await isEncryptedBackup(enc)).toBe(true)
    const file = readFileSync(enc)
    expect(file.includes(Buffer.from('conteudo-que-nao-pode'))).toBe(false)
    expect(file.includes(key.key)).toBe(false)
  })

  it('dois backups do mesmo arquivo com a mesma senha não saem iguais', async () => {
    const plain = randomBytes(CHUNK)
    const a = readFileSync((await sealed(plain)).enc)
    const b = readFileSync((await sealed(plain)).enc)
    expect(a.subarray(bodyOffset(a)).equals(b.subarray(bodyOffset(b)))).toBe(false)
  })
})

describe('backup cifrado por senha — recusas', () => {
  it('senha errada: erro próprio, antes de gravar qualquer coisa', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 3))
    const error = await failure(decryptFile(enc, out, 'outra-senha-qualquer'))
    expect(error.code).toBe('SENHA_INCORRETA')
    expect(error.message).toBe('Senha incorreta.')
    expect(existsSync(out)).toBe(false)
    expect(existsSync(`${out}.partial`)).toBe(false)
  })

  it('chave deste PC que não é a do arquivo também é senha incorreta', async () => {
    const { enc, out } = await sealed(randomBytes(10))
    const error = await failure(decryptFileWithKey(enc, out, randomBytes(32)))
    expect(error.code).toBe('SENHA_INCORRETA')
    expect(existsSync(out)).toBe(false)
  })

  it('truncado no meio de um bloco', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 3 + 20))
    const file = readFileSync(enc)
    writeFileSync(enc, file.subarray(0, bodyOffset(file) + BLOCK + 30))
    const error = await refused(enc, out, 'ARQUIVO_CORROMPIDO')
    expect(error.message).toBe('O arquivo de backup está incompleto ou foi alterado.')
  })

  it('truncado num limite de bloco (some o último bloco)', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 3 + 20))
    const file = readFileSync(enc)
    writeFileSync(enc, file.subarray(0, bodyOffset(file) + BLOCK * 3))
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('truncado logo depois do cabeçalho (nenhum bloco)', async () => {
    const { enc, out } = await sealed(randomBytes(10))
    const file = readFileSync(enc)
    writeFileSync(enc, file.subarray(0, bodyOffset(file)))
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('dois blocos trocados de lugar', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 3 + 20))
    const file = readFileSync(enc)
    const start = bodyOffset(file)
    const swapped = Buffer.concat([
      file.subarray(0, start),
      file.subarray(start + BLOCK, start + BLOCK * 2),
      file.subarray(start, start + BLOCK),
      file.subarray(start + BLOCK * 2)
    ])
    writeFileSync(enc, swapped)
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('bytes sobrando depois do último bloco', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK + 5))
    writeFileSync(enc, Buffer.concat([readFileSync(enc), randomBytes(40)]))
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('byte alterado no corpo: o que já tinha sido aberto não fica no disco', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 3 + 20))
    const file = readFileSync(enc)
    // No TERCEIRO bloco: os dois primeiros abrem e são gravados antes da falha.
    file[bodyOffset(file) + BLOCK * 2 + 5] ^= 0x01
    writeFileSync(enc, file)
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('byte alterado no cabeçalho', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK + 5))
    const file = readFileSync(enc)
    file[file.indexOf('"nonce":"') + 10] ^= 0x01
    writeFileSync(enc, file)
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
    await expect(readEncryptedHeader(enc)).rejects.toMatchObject({ code: 'ARQUIVO_CORROMPIDO' })
  })

  it('cabeçalho reescrito por quem conhece o formato: os blocos não autenticam', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 2 + 5))
    // Mesmo com o SHA-256 em claro refeito, o cabeçalho entra no AAD de cada bloco.
    writeFileSync(enc, withHeader(readFileSync(enc), (header) => void (header.extra = 'forjado')))
    expect(await readEncryptedHeader(enc)).not.toBeNull()
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })

  it('versão 2 no cabeçalho: pede para atualizar o app', async () => {
    const { enc, out } = await sealed(randomBytes(10))
    writeFileSync(enc, withHeader(readFileSync(enc), (header) => void (header.version = 2)))
    const error = await refused(enc, out, 'VERSAO_NAO_SUPORTADA')
    expect(error.message).toBe('Este backup foi feito por uma versão mais nova do Agent Code. Atualize o app para restaurar.')
    await expect(readEncryptedHeader(enc)).rejects.toMatchObject({ code: 'VERSAO_NAO_SUPORTADA' })
    // Continua sendo reconhecido como backup cifrado do app.
    expect(await isEncryptedBackup(enc)).toBe(true)
  })

  it('magia errada: não é um backup cifrado do app', async () => {
    const dir = mkdtempSync(join(root, 'magia-'))
    const zip = join(dir, 'comum.zip')
    writeFileSync(zip, Buffer.concat([Buffer.from('PK\x03\x04'), randomBytes(200)]))
    const curto = join(dir, 'curto.zip')
    writeFileSync(curto, 'AGENT')
    for (const file of [zip, curto]) {
      expect(await readEncryptedHeader(file)).toBeNull()
      expect(await isEncryptedBackup(file)).toBe(false)
    }
    const error = await failure(decryptFile(zip, join(dir, 'aberto.zip'), SENHA))
    expect(error.code).toBe('ARQUIVO_CORROMPIDO')
    expect(readdirSync(dir).sort()).toEqual(['comum.zip', 'curto.zip'])
  })

  it.each([
    ['N absurdo', (h: Record<string, any>) => void (h.kdf.N = 2 ** 30)],
    ['N que não é potência de 2', (h: Record<string, any>) => void (h.kdf.N = 2 ** 17 + 1)],
    // N e r válidos um a um, mas 128·N·r = 1 GiB de memória para o scrypt.
    ['N·r acima do teto de memória', (h: Record<string, any>) => void (h.kdf.N = 2 ** 20)],
    ['p absurdo', (h: Record<string, any>) => void (h.kdf.p = 1000)],
    ['bloco absurdo', (h: Record<string, any>) => void (h.chunkBytes = 2 ** 31)],
    ['sal vazio', (h: Record<string, any>) => void (h.kdf.salt = '')],
    ['cifra desconhecida', (h: Record<string, any>) => void (h.cipher = 'aes-256-ctr')]
  ])('cabeçalho com %s é recusado sem derivar nem alocar', async (_nome, change) => {
    const { enc, out } = await sealed(randomBytes(10))
    writeFileSync(enc, withHeader(readFileSync(enc), change))
    await expect(readEncryptedHeader(enc)).rejects.toMatchObject({ code: 'ARQUIVO_CORROMPIDO' })
    const error = await failure(decryptFile(enc, out, SENHA))
    expect(error.code).toBe('ARQUIVO_CORROMPIDO')
    expect(existsSync(out)).toBe(false)
  })

  it('tamanho de cabeçalho absurdo é recusado sem ler o resto', async () => {
    const { enc, out } = await sealed(randomBytes(10))
    const file = readFileSync(enc)
    file.writeUInt32BE(0xffffffff, MAGIC.length)
    writeFileSync(enc, file)
    await refused(enc, out, 'ARQUIVO_CORROMPIDO')
  })
})

describe('backup cifrado por senha — cancelamento e saída parcial', () => {
  it('cancelar a cifra no meio apaga o parcial e não cria o destino', async () => {
    const dir = mkdtempSync(join(root, 'cancela-'))
    const source = join(dir, 'backup.zip')
    writeFileSync(source, randomBytes(CHUNK * 50))
    const target = `${source}.acenc`
    const controller = new AbortController()
    // Já cancelado depois do primeiro bloco: o laço confere o sinal a cada bloco.
    const running = encryptFile(source, target, key, controller.signal, { chunkBytes: CHUNK })
    controller.abort()
    const error = await failure(running)
    expect(error.code).toBe('CANCELADO')
    expect(readdirSync(dir)).toEqual(['backup.zip'])
  })

  it('cancelar a abertura no meio apaga o parcial e não cria o destino', async () => {
    const { dir, enc, out } = await sealed(randomBytes(CHUNK * 50))
    const controller = new AbortController()
    const running = decryptFileWithKey(enc, out, key.key, controller.signal)
    controller.abort()
    const error = await failure(running)
    expect(error.code).toBe('CANCELADO')
    expect(readdirSync(dir).sort()).toEqual(['backup.zip', 'backup.zip.acenc'])
  })

  it('sinal já cancelado: nem abre os arquivos', async () => {
    const { dir, enc, out } = await sealed(randomBytes(10))
    const controller = new AbortController()
    controller.abort()
    expect((await failure(decryptFile(enc, out, SENHA, controller.signal))).code).toBe('CANCELADO')
    expect(readdirSync(dir).sort()).toEqual(['backup.zip', 'backup.zip.acenc'])
  })

  it('falha ao abrir não apaga um destino bom que já existia', async () => {
    const { enc, out } = await sealed(randomBytes(CHUNK * 2))
    writeFileSync(out, 'restauracao anterior')
    const file = readFileSync(enc)
    file[file.length - 1] ^= 0x01
    writeFileSync(enc, file)
    expect((await failure(decryptFileWithKey(enc, out, key.key))).code).toBe('ARQUIVO_CORROMPIDO')
    expect(readFileSync(out, 'utf8')).toBe('restauracao anterior')
    expect(existsSync(`${out}.partial`)).toBe(false)
  })

  it('origem que não existe: erro do sistema, sem parcial', async () => {
    const dir = mkdtempSync(join(root, 'sem-origem-'))
    await expect(encryptFile(join(dir, 'nao-existe.zip'), join(dir, 'x.acenc'), key)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(readdirSync(dir)).toEqual([])
  })
})
