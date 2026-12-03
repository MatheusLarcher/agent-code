import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { ZipFile } from 'yazl'
import { BackupError } from './errors'
import { BACKUP_FORMAT_VERSION, type BackupManifest, type BackupManifestItem } from './manifest'

/** Apoio só dos testes do backup: zips montados à mão (inclusive maliciosos) e manifestos mínimos. */

export const sha256 = (data: Buffer | string): string => createHash('sha256').update(data).digest('hex')

export interface RawEntry {
  name: string
  data: Buffer
  /** Modo Unix com os bits de tipo (0o120777 = link simbólico). */
  mode?: number
}

/**
 * Um zip escrito direto pelo yazl, sem as checagens do nosso escritor. `rename`
 * troca um nome por outro do MESMO tamanho nos bytes prontos: é como nasce um
 * zip com `../x` ou `/abs`, que o yazl se recusa a escrever.
 */
export async function writeRawZip(file: string, entries: RawEntry[], rename: Record<string, string> = {}): Promise<void> {
  const zip = new ZipFile()
  for (const entry of entries) zip.addBuffer(entry.data, entry.name, entry.mode === undefined ? {} : { mode: entry.mode })
  zip.end()
  const chunks: Buffer[] = []
  for await (const chunk of zip.outputStream) chunks.push(chunk as Buffer)
  const bytes = Buffer.concat(chunks)
  for (const [from, to] of Object.entries(rename)) {
    const a = Buffer.from(from, 'utf8')
    const b = Buffer.from(to, 'utf8')
    if (a.length !== b.length) throw new Error('rename: os nomes precisam ter o mesmo tamanho')
    let hits = 0
    for (let at = bytes.indexOf(a); at !== -1; at = bytes.indexOf(a, at + 1)) {
      b.copy(bytes, at)
      hits += 1
    }
    // Cabeçalho local + diretório central.
    if (hits !== 2) throw new Error(`rename: "${from}" apareceu ${hits} vez(es) no zip, esperava 2`)
  }
  await writeFile(file, bytes)
}

export const itemOf = (path: string, data: Buffer, type = 'anexos'): BackupManifestItem => ({
  type,
  group: 'conversas',
  path,
  size: data.length,
  sha256: sha256(data)
})

export const manifestOf = (items: BackupManifestItem[], extra: Partial<BackupManifest> = {}): BackupManifest => ({
  kind: 'agent-code-backup',
  formatVersion: BACKUP_FORMAT_VERSION,
  archive: 'conversas',
  backupId: 'backup-de-teste',
  appVersion: '0.0.0-teste',
  createdAt: '2026-01-02T03:04:05.000Z',
  machine: 'pc-de-exemplo',
  installationId: 'instalacao-de-teste',
  groups: ['conversas'],
  contentHash: 'a'.repeat(64),
  database: null,
  items,
  pendencias: [],
  avisos: [],
  ...extra
})

/** O código do `BackupError` com que a promessa rejeitou (ou o erro, se foi outro). */
export async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof BackupError) return error.code
    return `outro erro: ${(error as NodeJS.ErrnoException).code ?? String(error)}`
  }
  return 'não rejeitou'
}
