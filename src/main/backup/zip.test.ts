// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codeOf, itemOf, manifestOf, sha256, writeRawZip, type RawEntry } from './backupTestHarness'
import { BackupError } from './errors'
import { NEWER_FORMAT_MESSAGE, serializeManifest, type BackupManifest, type BackupManifestItem } from './manifest'
import { extractBackup, readBackupManifest, verifyBackup } from './zipReader'
import { ZipWriter } from './zipWriter'

let root: string
let seq = 0
/** Uma pasta nova e vazia por caso: nenhum teste vê o que o outro gravou. */
const fresh = async (): Promise<string> => {
  const dir = join(root, `caso-${(seq += 1)}`)
  await mkdir(dir, { recursive: true })
  return dir
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-zip-'))
})
afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

/** Um zip de backup válido, montado sem o nosso escritor (para variar só o que o teste quer). */
async function backupZip(dir: string, entries: RawEntry[], manifest: BackupManifest, rename?: Record<string, string>): Promise<string> {
  const file = join(dir, 'backup.zip')
  await writeRawZip(file, [...entries, { name: 'manifest.json', data: serializeManifest(manifest) }], rename)
  return file
}

describe('escritor e leitor do zip: ida e volta', () => {
  const big = randomBytes(300_000)
  const text = Buffer.from('# Perfil\n\nGosta de respostas curtas.\n', 'utf8')
  let dir: string
  let file: string
  let items: BackupManifestItem[]
  let sizeBytes: number

  beforeAll(async () => {
    dir = await fresh()
    const src = join(dir, 'origem')
    await mkdir(src)
    await writeFile(join(src, 'grande.bin'), big)
    await writeFile(join(src, 'vazio.txt'), '')
    file = join(dir, 'saida.zip')
    const writer = new ZipWriter(file)
    writer.addBuffer(Buffer.from('leia', 'utf8'), 'LEIA-ME.txt')
    const entries = [
      { type: 'anexos', ...(await writer.addFile(join(src, 'grande.bin'), 'anexos/c1/grande.bin')) },
      { type: 'anexos', ...(await writer.addFile(join(src, 'vazio.txt'), 'anexos/c1/vazio.txt', { compress: false })) },
      { type: 'planos', ...writer.addBuffer(text, 'planos/ação ç/perfil.md') }
    ]
    items = entries.map((entry) => ({ ...entry, group: 'conversas' as const }))
    writer.addBuffer(serializeManifest(manifestOf(items)), 'manifest.json')
    sizeBytes = await writer.finish()
  })

  it('o tamanho e o sha256 de cada entrada saem da mesma leitura que foi para o zip', async () => {
    expect(items.map((item) => [item.path, item.size, item.sha256])).toEqual([
      ['anexos/c1/grande.bin', big.length, sha256(big)],
      ['anexos/c1/vazio.txt', 0, sha256('')],
      ['planos/ação ç/perfil.md', text.length, sha256(text)]
    ])
    expect(sizeBytes).toBe((await readFile(file)).length)
  })

  it('lê o manifesto e confere o arquivo inteiro sem gravar nada', async () => {
    expect((await readBackupManifest(file)).items).toEqual(items)
    const verified = await verifyBackup(file)
    expect(verified.items.map((item) => item.path).sort()).toEqual(items.map((item) => item.path).sort())
  })

  it('extrai os itens do manifesto com os mesmos bytes; manifesto e LEIA-ME não saem', async () => {
    const dest = join(dir, 'destino')
    const result = await extractBackup(file, dest)
    expect(result.items).toHaveLength(3)
    expect((await readFile(join(dest, 'anexos', 'c1', 'grande.bin'))).equals(big)).toBe(true)
    expect((await readFile(join(dest, 'anexos', 'c1', 'vazio.txt'))).length).toBe(0)
    expect(await readFile(join(dest, 'planos', 'ação ç', 'perfil.md'), 'utf8')).toBe(text.toString('utf8'))
    expect((await readdir(dest)).sort()).toEqual(['anexos', 'planos'])
  })

  it('extrai só o que `only` aceitar', async () => {
    const dest = join(dir, 'so-planos')
    const result = await extractBackup(file, dest, { only: (item) => item.type === 'planos' })
    expect(result.items.map((item) => item.path)).toEqual(['planos/ação ç/perfil.md'])
    expect(await readdir(dest)).toEqual(['planos'])
  })

  it('não grava por cima de um arquivo que já estava no destino', async () => {
    const dest = join(dir, 'ocupado')
    await mkdir(join(dest, 'anexos', 'c1'), { recursive: true })
    await writeFile(join(dest, 'anexos', 'c1', 'vazio.txt'), 'já estava aqui')
    expect(await codeOf(extractBackup(file, dest))).toBe('outro erro: EEXIST')
    expect(await readFile(join(dest, 'anexos', 'c1', 'vazio.txt'), 'utf8')).toBe('já estava aqui')
  })
})

describe('escritor do zip: o que ele recusa', () => {
  it('caminho inseguro e entrada repetida', async () => {
    const dir = await fresh()
    const writer = new ZipWriter(join(dir, 'a.zip'))
    const data = Buffer.from('x')
    for (const path of ['../fora.txt', '/abs.txt', 'a\\b.txt', 'a//b', '']) {
      expect(() => writer.addBuffer(data, path), path).toThrowError(BackupError)
    }
    writer.addBuffer(data, 'a.txt')
    expect(() => writer.addBuffer(data, 'a.txt')).toThrowError(/repetida/)
    await writer.discard()
    expect(existsSync(join(dir, 'a.zip'))).toBe(false)
  })

  it('arquivo que não abre (sumiu ou é link) rejeita sem derrubar o zip', async () => {
    const dir = await fresh()
    await writeFile(join(dir, 'segredo-de-fora.txt'), 'não pode entrar')
    await symlink(join(dir, 'segredo-de-fora.txt'), join(dir, 'link.txt'))
    await writeFile(join(dir, 'bom.txt'), 'entra')
    const file = join(dir, 'a.zip')
    const writer = new ZipWriter(file)
    await expect(writer.addFile(join(dir, 'nao-existe.txt'), 'x/nao-existe.txt')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(writer.addFile(join(dir, 'link.txt'), 'x/link.txt')).rejects.toMatchObject({ code: 'ELOOP' })
    await expect(writer.addFile(dir, 'x/pasta')).rejects.toThrow()
    expect(writer.failed).toBe(false)
    const good = await writer.addFile(join(dir, 'bom.txt'), 'x/bom.txt')
    writer.addBuffer(serializeManifest(manifestOf([{ type: 'anexos', group: 'conversas', ...good }])), 'manifest.json')
    await writer.finish()
    // O caminho de quem falhou ficou livre, e o zip só tem o que entrou de verdade.
    expect((await verifyBackup(file)).items.map((item) => item.path)).toEqual(['x/bom.txt'])
  })

  it('não escreve por cima de um arquivo que já existe, nem o apaga ao desistir', async () => {
    const dir = await fresh()
    const file = join(dir, 'ja-existe.zip')
    await writeFile(file, 'não é meu')
    const writer = new ZipWriter(file)
    writer.addBuffer(Buffer.from('x'), 'a.txt')
    await expect(writer.finish()).rejects.toMatchObject({ code: 'EEXIST' })
    await writer.discard()
    expect(await readFile(file, 'utf8')).toBe('não é meu')
  })

  it('cancelado pelo sinal: rejeita com CANCELADO e o descarte apaga o arquivo', async () => {
    const dir = await fresh()
    const file = join(dir, 'cancelado.zip')
    const control = new AbortController()
    const writer = new ZipWriter(file, control.signal)
    writer.addBuffer(Buffer.from('x'), 'a.txt')
    control.abort()
    expect(writer.failed).toBe(true)
    expect(() => writer.addBuffer(Buffer.from('y'), 'b.txt')).toThrowError('Backup cancelado.')
    expect(await codeOf(writer.finish())).toBe('CANCELADO')
    await writer.discard()
    expect(existsSync(file)).toBe(false)
  })
})

describe('leitor do zip: o arquivo é entrada externa', () => {
  const good = Buffer.from('conteúdo fictício')

  it('zip-slip: `..` no nome da entrada é recusado e nada sai da pasta de destino', async () => {
    const dir = await fresh()
    const file = await backupZip(dir, [{ name: 'aa/fora.txt', data: good }], manifestOf([itemOf('aa/fora.txt', good)]), { 'aa/fora.txt': '../fora.txt' })
    const dest = join(dir, 'destino', 'dentro')
    expect(await codeOf(extractBackup(file, dest))).toBe('CAMINHO_INSEGURO')
    expect(await codeOf(verifyBackup(file))).toBe('CAMINHO_INSEGURO')
    expect(existsSync(join(dir, 'destino', 'fora.txt'))).toBe(false)
    expect(existsSync(join(dir, 'fora.txt'))).toBe(false)
  })

  it('zip-slip: caminho absoluto e barra invertida são recusados', async () => {
    for (const [benign, evil] of [
      ['Xabs.txt', '/abs.txt'],
      ['a_b.txt', 'a\\b.txt'],
      ['aa/x.txt', 'C:/x.txt'],
      ['a/bb/c.txt', 'a/../c.txt']
    ]) {
      const dir = await fresh()
      const file = await backupZip(dir, [{ name: benign, data: good }], manifestOf([itemOf(benign, good)]), { [benign]: evil })
      expect(await codeOf(extractBackup(file, join(dir, 'destino'))), evil).toBe('CAMINHO_INSEGURO')
      expect(existsSync(join(dir, 'destino')) ? await readdir(join(dir, 'destino')) : [], evil).toEqual([])
    }
    expect(existsSync('/abs.txt')).toBe(false)
  })

  it('entrada que é link simbólico é recusada, mesmo declarada no manifesto', async () => {
    const dir = await fresh()
    const target = Buffer.from('/etc/passwd')
    const file = await backupZip(dir, [{ name: 'anexos/link', data: target, mode: 0o120777 }], manifestOf([itemOf('anexos/link', target)]))
    const dest = join(dir, 'destino')
    expect(await codeOf(extractBackup(file, dest))).toBe('CAMINHO_INSEGURO')
    expect(await codeOf(verifyBackup(file))).toBe('CAMINHO_INSEGURO')
    expect(existsSync(join(dest, 'anexos', 'link'))).toBe(false)
  })

  it('pasta do destino que é link para fora não recebe arquivo', async () => {
    const dir = await fresh()
    const file = await backupZip(dir, [{ name: 'anexos/a.txt', data: good }], manifestOf([itemOf('anexos/a.txt', good)]))
    const dest = join(dir, 'destino')
    const outside = join(dir, 'fora')
    await mkdir(dest)
    await mkdir(outside)
    await symlink(outside, join(dest, 'anexos'))
    expect(await codeOf(extractBackup(file, dest))).toBe('CAMINHO_INSEGURO')
    expect(await readdir(outside)).toEqual([])
  })

  it('conteúdo diferente do declarado (sha256 ou tamanho) é recusado e não fica no destino', async () => {
    const dir = await fresh()
    const wrongSha = await backupZip(dir, [{ name: 'anexos/a.txt', data: good }], manifestOf([{ ...itemOf('anexos/a.txt', good), sha256: sha256('outro') }]))
    expect(await codeOf(verifyBackup(wrongSha))).toBe('CONTEUDO_DIVERGENTE')
    expect(await codeOf(extractBackup(wrongSha, join(dir, 'destino')))).toBe('CONTEUDO_DIVERGENTE')
    expect(existsSync(join(dir, 'destino', 'anexos', 'a.txt'))).toBe(false)

    const other = await fresh()
    const wrongSize = await backupZip(other, [{ name: 'anexos/a.txt', data: good }], manifestOf([{ ...itemOf('anexos/a.txt', good), size: 3 }]))
    expect(await codeOf(extractBackup(wrongSize, join(other, 'destino')))).toBe('CONTEUDO_DIVERGENTE')
    expect(existsSync(join(other, 'destino', 'anexos', 'a.txt'))).toBe(false)
  })

  it('arquivo a mais no zip ou a menos do que o manifesto declara é recusado', async () => {
    const extra = await fresh()
    const withExtra = await backupZip(extra, [{ name: 'anexos/a.txt', data: good }, { name: 'intruso.sh', data: good }], manifestOf([itemOf('anexos/a.txt', good)]))
    expect(await codeOf(extractBackup(withExtra, join(extra, 'destino')))).toBe('CONTEUDO_DIVERGENTE')
    expect(existsSync(join(extra, 'destino', 'intruso.sh'))).toBe(false)

    const missing = await fresh()
    const withMissing = await backupZip(missing, [{ name: 'anexos/a.txt', data: good }], manifestOf([itemOf('anexos/a.txt', good), itemOf('anexos/b.txt', good)]))
    expect(await codeOf(verifyBackup(withMissing))).toBe('CONTEUDO_DIVERGENTE')
  })

  it('entrada repetida e manifesto que lista o próprio manifesto são recusados', async () => {
    const dir = await fresh()
    // Dois nomes iguais no zip: o yazl deixa escrever um `a.tyt` que vira `a.txt` nos bytes.
    const file = join(dir, 'repetido.zip')
    await writeRawZip(
      file,
      [{ name: 'a.txt', data: good }, { name: 'manifest.json', data: serializeManifest(manifestOf([itemOf('a.txt', good)])) }, { name: 'a.tyt', data: good }],
      { 'a.tyt': 'a.txt' }
    ).catch(() => undefined)
    if (existsSync(file)) expect(await codeOf(verifyBackup(file))).toBe('ARQUIVO_INVALIDO')

    const self = await fresh()
    const data = Buffer.from('x')
    const listed = await backupZip(self, [], manifestOf([itemOf('manifest.json', data)]))
    expect(await codeOf(verifyBackup(listed))).toBe('ARQUIVO_INVALIDO')
  })

  it('formato mais novo: recusa com a mensagem de atualizar o app', async () => {
    const dir = await fresh()
    const file = await backupZip(dir, [{ name: 'anexos/a.txt', data: good }], manifestOf([itemOf('anexos/a.txt', good)], { formatVersion: 2 }))
    await expect(readBackupManifest(file)).rejects.toThrowError(NEWER_FORMAT_MESSAGE)
    expect(await codeOf(extractBackup(file, join(dir, 'destino')))).toBe('VERSAO_MAIS_NOVA')
    expect(existsSync(join(dir, 'destino'))).toBe(false)
  })

  it('campo e tipo de item desconhecidos são tolerados: o item sai como os outros e o restaurador decide', async () => {
    const dir = await fresh()
    const manifest = { ...manifestOf([itemOf('anexos/a.txt', good), itemOf('hologramas/h1.bin', good, 'holograma')]), campoDoFuturo: { x: 1 } }
    const file = await backupZip(dir, [{ name: 'anexos/a.txt', data: good }, { name: 'hologramas/h1.bin', data: good }], manifest)
    const result = await extractBackup(file, join(dir, 'destino'))
    expect(result.items.map((item) => item.type).sort()).toEqual(['anexos', 'holograma'])
    expect(result.manifest).not.toHaveProperty('campoDoFuturo')
  })

  it('o que não é zip, zip sem manifesto e arquivo que não existe', async () => {
    const dir = await fresh()
    await writeFile(join(dir, 'lixo.zip'), randomBytes(2048))
    expect(await codeOf(readBackupManifest(join(dir, 'lixo.zip')))).toBe('ARQUIVO_INVALIDO')
    await writeRawZip(join(dir, 'sem-manifesto.zip'), [{ name: 'a.txt', data: good }])
    expect(await codeOf(readBackupManifest(join(dir, 'sem-manifesto.zip')))).toBe('ARQUIVO_INVALIDO')
    expect(await codeOf(readBackupManifest(join(dir, 'nao-existe.zip')))).toBe('outro erro: ENOENT')
  })
})
