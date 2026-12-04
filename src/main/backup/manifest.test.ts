// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { BackupError } from './errors'
import {
  BACKUP_FORMAT_VERSION,
  NEWER_FORMAT_MESSAGE,
  computeContentHash,
  isKnownItemType,
  isSafeZipPath,
  parseManifest,
  serializeManifest,
  stableJson,
  type BackupManifest
} from './manifest'

const sha = (char: string): string => char.repeat(64)

const manifest = (): BackupManifest => ({
  kind: 'agent-code-backup',
  formatVersion: BACKUP_FORMAT_VERSION,
  archive: 'conversas',
  backupId: 'b-1',
  appVersion: '0.0.0-teste',
  createdAt: '2026-01-02T03:04:05.000Z',
  machine: 'pc-de-exemplo',
  installationId: 'inst-1',
  groups: ['conversas'],
  contentHash: sha('a'),
  database: { path: 'banco/banco.dump', serverVersion: '18.0', schemaVersion: 7, tables: { conversations: 2 }, contentHash: sha('b') },
  items: [
    { type: 'banco', group: 'conversas', path: 'banco/banco.dump', size: 10, sha256: sha('c') },
    { type: 'anexos', group: 'conversas', path: 'anexos/a/foto.png', size: 3, sha256: sha('d') }
  ],
  pendencias: [],
  avisos: []
})

const codeOf = (run: () => unknown): string | undefined => {
  try {
    run()
  } catch (error) {
    return error instanceof BackupError ? error.code : `outro erro: ${String(error)}`
  }
  return undefined
}

describe('manifesto do backup', () => {
  it('vai e volta igual (objeto, texto e Buffer)', () => {
    const original = manifest()
    expect(parseManifest(serializeManifest(original))).toEqual(original)
    expect(parseManifest(serializeManifest(original).toString('utf8'))).toEqual(original)
    expect(parseManifest(structuredClone(original))).toEqual(original)
  })

  it('recusa o formato mais novo com a mensagem de atualizar o app, antes de olhar o resto', () => {
    // Um formato novo pode ter mudado de forma: só `kind` e `formatVersion` são lidos.
    const newer = { kind: 'agent-code-backup', formatVersion: BACKUP_FORMAT_VERSION + 1, itens: 'outra forma' }
    expect(() => parseManifest(newer)).toThrowError(NEWER_FORMAT_MESSAGE)
    expect(codeOf(() => parseManifest(newer))).toBe('VERSAO_MAIS_NOVA')
    expect(NEWER_FORMAT_MESSAGE).toBe('Este backup foi feito por uma versão mais nova do Agent Code. Atualize o app para restaurar.')
  })

  it('ignora campo desconhecido, em qualquer nível', () => {
    const raw = structuredClone(manifest()) as unknown as Record<string, unknown>
    raw['campoNovo'] = { qualquer: 'coisa' }
    ;(raw['items'] as Array<Record<string, unknown>>)[1]['permissoes'] = '0644'
    ;(raw['database'] as Record<string, unknown>)['extensoes'] = ['vector']
    expect(parseManifest(raw)).toEqual(manifest())
  })

  it('mantém item e pendência de tipo desconhecido como texto, para o restaurador pular', () => {
    const raw = manifest()
    raw.items.push({ type: 'holograma', group: 'extras', path: 'hologramas/h1.bin', size: 1, sha256: sha('e') })
    raw.pendencias.push({ id: 'x:1', tipo: 'extensao', nome: 'n', origem: 'o', comando: 'c' })
    const parsed = parseManifest(serializeManifest(raw))
    expect(parsed.items.at(-1)?.type).toBe('holograma')
    expect(parsed.pendencias[0].tipo).toBe('extensao')
    expect(parsed.items.filter((item) => isKnownItemType(item.type)).map((item) => item.type)).toEqual(['banco', 'anexos'])
    expect(isKnownItemType('toString')).toBe(false)
  })

  it('manifesto sem pendências nem avisos lê como listas vazias', () => {
    const raw = structuredClone(manifest()) as unknown as Record<string, unknown>
    delete raw['pendencias']
    delete raw['avisos']
    expect(parseManifest(raw)).toMatchObject({ pendencias: [], avisos: [] })
  })

  it('recusa o que não é backup, o que está corrompido e caminho inseguro', () => {
    expect(codeOf(() => parseManifest('{ não é json'))).toBe('ARQUIVO_INVALIDO')
    expect(codeOf(() => parseManifest({ kind: 'outra-coisa', formatVersion: 1 }))).toBe('ARQUIVO_INVALIDO')
    expect(codeOf(() => parseManifest({ kind: 'agent-code-backup' }))).toBe('ARQUIVO_INVALIDO')
    expect(codeOf(() => parseManifest(null))).toBe('ARQUIVO_INVALIDO')
    for (const path of ['../fora.txt', '/etc/passwd', 'a\\b', 'C:/x', 'a//b', 'a/./b', '']) {
      const raw = manifest()
      raw.items[1].path = path
      expect(codeOf(() => parseManifest(raw)), path).toBe('ARQUIVO_INVALIDO')
    }
    const semHash = manifest() as unknown as Record<string, unknown>
    semHash['contentHash'] = 'curto'
    expect(codeOf(() => parseManifest(semHash))).toBe('ARQUIVO_INVALIDO')
  })
})

describe('caminho dentro do zip', () => {
  it('aceita só caminho relativo com barra normal', () => {
    for (const ok of ['a', 'a/b.txt', 'memorias/user/perfil.md', '.credentials.json', 'a b/ç.txt', '..a/b..']) {
      expect(isSafeZipPath(ok), ok).toBe(true)
    }
    for (const bad of ['', '/a', '../a', 'a/../b', 'a/..', './a', 'a/', 'a//b', 'a\\b', 'c:/a', 'C:a', 'a\0b', 7, null, 'x'.repeat(5000)]) {
      expect(isSafeZipPath(bad), String(bad).slice(0, 20)).toBe(false)
    }
  })
})

describe('contentHash', () => {
  const items = manifest().items

  it('não depende da ordem dos itens', () => {
    expect(computeContentHash([...items].reverse())).toBe(computeContentHash(items))
  })

  it('muda com o conteúdo ou com o caminho de um item', () => {
    const base = computeContentHash(items)
    expect(computeContentHash([items[0], { ...items[1], sha256: sha('f') }])).not.toBe(base)
    expect(computeContentHash([items[0], { ...items[1], path: 'anexos/a/outra.png' }])).not.toBe(base)
    expect(computeContentHash([items[0]])).not.toBe(base)
  })

  it('usa o hash do conteúdo do banco no lugar do sha256 do dump', () => {
    const database = { path: 'banco/banco.dump', contentHash: sha('b') }
    const first = computeContentHash(items, database)
    // O arquivo do pg_dump muda a cada geração (data no cabeçalho); o conteúdo não.
    const again = computeContentHash([{ ...items[0], sha256: sha('9') }, items[1]], database)
    expect(again).toBe(first)
    expect(computeContentHash(items, { ...database, contentHash: sha('8') })).not.toBe(first)
    expect(computeContentHash(items)).not.toBe(first)
  })
})

describe('stableJson', () => {
  it('ordena as chaves em todos os níveis e mantém a ordem das listas', () => {
    expect(stableJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } }, 0)).toBe('{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}')
  })
})
