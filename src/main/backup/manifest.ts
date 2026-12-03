import { createHash } from 'node:crypto'
import { z } from 'zod'
import { BackupError } from './errors'
import { BACKUP_ARCHIVES, BACKUP_GROUPS, ITEM_GROUP, type BackupArchive, type BackupGroup, type BackupItemType } from './inventory'

/**
 * O manifesto de um arquivo de backup (`manifest.json` dentro do zip): o que o
 * arquivo leva, de onde veio e o sha256 de cada item.
 *
 * Compatibilidade — o contrato que `fixtures.test.ts` segura:
 * - lê-se todo `formatVersion` menor ou igual ao deste app; maior é recusado
 *   com a mensagem de "atualize o app";
 * - campo que este app não conhece é ignorado (o schema nunca é estrito);
 * - item de `type` desconhecido fica no manifesto como texto e quem restaura
 *   pula: uma versão nova pode levar mais coisas sem quebrar a antiga.
 * `formatVersion` só sobe quando um arquivo novo deixa de servir a um app antigo.
 */

export const BACKUP_KIND = 'agent-code-backup'
export const BACKUP_FORMAT_VERSION = 1

export const MANIFEST_PATH = 'manifest.json'
export const README_PATH = 'LEIA-ME.txt'
export const DATABASE_DUMP_PATH = 'banco/banco.dump'

export const NEWER_FORMAT_MESSAGE =
  'Este backup foi feito por uma versão mais nova do Agent Code. Atualize o app para restaurar.'

/** Teto do caminho de uma entrada: acima disto nenhum sistema de arquivos grava. */
const MAX_PATH_LENGTH = 4096

/**
 * Caminho que pode existir dentro do zip: relativo, com `/`, sem `..`, sem
 * barra invertida e sem `\0`. Vale na escrita (o que o gerador põe) e na
 * leitura (o que um arquivo de fora diz ter) — o arquivo é entrada externa.
 */
export function isSafeZipPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > MAX_PATH_LENGTH) return false
  if (path.includes('\0') || path.includes('\\')) return false
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return false
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

/** Um nome só (pasta de conta, skill): caminho seguro de um segmento. */
export const isSafeZipSegment = (name: string): boolean => isSafeZipPath(name) && !name.includes('/')

const itemSchema = z.object({
  /** Texto livre de propósito: tipo que este app não conhece não é erro. */
  type: z.string().min(1),
  group: z.enum(BACKUP_GROUPS),
  path: z.string().refine(isSafeZipPath, 'caminho inseguro'),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/)
})

const pendenciaSchema = z.object({
  id: z.string().min(1),
  /** Hoje 'mcp' ou 'plugin'; texto livre pelo mesmo motivo do `type` dos itens. */
  tipo: z.string().min(1),
  nome: z.string(),
  origem: z.string(),
  comando: z.string()
})

const databaseSchema = z.object({
  path: z.string().refine(isSafeZipPath, 'caminho inseguro'),
  serverVersion: z.string().nullable(),
  /** Maior versão em `schema_migrations` no momento do dump. */
  schemaVersion: z.number().int().nonnegative(),
  /** Linhas por tabela, só das tabelas que vão com dados no dump. */
  tables: z.record(z.string(), z.number().int().nonnegative()),
  /** Hash do CONTEÚDO do banco (dumpContentHash.ts); é o que entra no `contentHash` no lugar do sha256 do dump. */
  contentHash: z.string().regex(/^[0-9a-f]{64}$/).optional()
})

const manifestSchema = z.object({
  kind: z.literal(BACKUP_KIND),
  formatVersion: z.number().int().positive(),
  archive: z.enum(BACKUP_ARCHIVES),
  /** O mesmo nos dois arquivos de uma geração. */
  backupId: z.string().min(1),
  appVersion: z.string(),
  createdAt: z.string(),
  machine: z.string(),
  installationId: z.string(),
  groups: z.array(z.enum(BACKUP_GROUPS)),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  database: databaseSchema.nullable(),
  items: z.array(itemSchema),
  pendencias: z.array(pendenciaSchema).default([]),
  avisos: z.array(z.string()).default([])
})

export interface BackupManifestItem {
  type: BackupItemType | (string & {})
  group: BackupGroup
  path: string
  size: number
  sha256: string
}

export interface BackupPendencia {
  id: string
  tipo: 'mcp' | 'plugin' | (string & {})
  nome: string
  /** De onde vem: 'user' ou a pasta do projeto (MCP); o marketplace (plugin). */
  origem: string
  /** O que precisa existir ou ser rodado no computador novo. */
  comando: string
}

export interface BackupManifestDatabase {
  path: string
  serverVersion: string | null
  schemaVersion: number
  tables: Record<string, number>
  contentHash?: string
}

export interface BackupManifest {
  kind: typeof BACKUP_KIND
  formatVersion: number
  archive: BackupArchive
  backupId: string
  appVersion: string
  createdAt: string
  machine: string
  installationId: string
  groups: BackupGroup[]
  contentHash: string
  database: BackupManifestDatabase | null
  items: BackupManifestItem[]
  pendencias: BackupPendencia[]
  avisos: string[]
}

/** O tipo é um dos que este app sabe restaurar? (os outros são pulados, sem erro) */
export function isKnownItemType(type: string): type is BackupItemType {
  return Object.hasOwn(ITEM_GROUP, type)
}

const invalid = (message: string, cause?: unknown): BackupError => new BackupError('ARQUIVO_INVALIDO', message, { cause })

/**
 * Valida o manifesto lido de um arquivo. A versão é conferida ANTES do resto:
 * um formato mais novo pode ter mudado de forma, e a mensagem certa é "atualize
 * o app", não "arquivo corrompido".
 */
export function parseManifest(input: unknown): BackupManifest {
  let raw: unknown = input
  if (typeof input === 'string' || Buffer.isBuffer(input)) {
    try {
      raw = JSON.parse(typeof input === 'string' ? input : input.toString('utf8')) as unknown
    } catch (cause) {
      throw invalid('O manifesto deste backup não pôde ser lido: o arquivo está corrompido.', cause)
    }
  }
  if (typeof raw !== 'object' || raw === null || (raw as { kind?: unknown }).kind !== BACKUP_KIND) {
    throw invalid('Este arquivo não é um backup do Agent Code.')
  }
  const version = (raw as { formatVersion?: unknown }).formatVersion
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw invalid('O manifesto deste backup não diz a versão do formato: o arquivo está corrompido.')
  }
  if (version > BACKUP_FORMAT_VERSION) throw new BackupError('VERSAO_MAIS_NOVA', NEWER_FORMAT_MESSAGE)
  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path.length ? issue.path.join('.') : 'manifesto'
    throw invalid(`O manifesto deste backup está incompleto ou corrompido (${where}).`, parsed.error)
  }
  return parsed.data
}

export function serializeManifest(manifest: BackupManifest): Buffer {
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

/**
 * A impressão digital do CONTEÚDO de um arquivo de backup: a rotina compara
 * com a do último backup e só regrava o arquivo que mudou.
 *
 * É o sha256 das linhas ordenadas `caminho\tsha256` de todos os itens. O dump
 * entra pelo hash do conteúdo do banco, não pelo sha256 do arquivo: o formato
 * do pg_dump carrega a data no cabeçalho e mudaria a cada geração. `createdAt`
 * e `backupId` ficam de fora pelo mesmo motivo.
 */
export function computeContentHash(
  items: ReadonlyArray<Pick<BackupManifestItem, 'path' | 'sha256'>>,
  database?: Pick<BackupManifestDatabase, 'path' | 'contentHash'> | null
): string {
  const lines = items.map((item) => {
    const sha = database?.contentHash && item.path === database.path ? database.contentHash : item.sha256
    return `${item.path}\t${sha}`
  })
  // Ordem por código, não por idioma: a mesma em qualquer computador.
  lines.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return createHash('sha256').update(lines.join('\n'), 'utf8').digest('hex')
}

/** JSON com as chaves em ordem alfabética, em todos os níveis: os mesmos dados dão os mesmos bytes. */
export function stableJson(value: unknown, indent = 2): string {
  const sort = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(sort)
    if (typeof input !== 'object' || input === null) return input
    const record = input as Record<string, unknown>
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sort(record[key])]))
  }
  return JSON.stringify(sort(value), null, indent)
}
