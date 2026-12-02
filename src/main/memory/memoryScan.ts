import { readdir, readFile, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import { join } from 'node:path'
import { memorySummary, metaTermsOf, normalizedTerms } from './memoryText'

/**
 * Varredura da pasta de memórias feita FORA do processo main (worker_threads):
 * listar, dar stat, ler e tokenizar ~1.000 arquivos custava centenas de ms de
 * CPU na thread principal, e é isso que travava a tela ao ler as memórias.
 *
 * Módulo puro (sem 'electron'): roda no worker e, sem o bundle dele, na própria
 * thread como reserva. O main manda os stats que já conhece; o que não mudou
 * volta só como referência (`keep`), sem reenviar corpo nem termos.
 */

/** O que o main já tem de um arquivo: basta para decidir se precisa reler. */
export interface KnownStat {
  relPath: string
  fullPath: string
  mtimeMs: number
  ctimeMs: number
  sizeBytes: number
}

export interface ScanRequest {
  dir: string
  known: KnownStat[]
  /** Caminhos citados pelo vigia: relidos mesmo com stat igual. */
  forced: string[]
}

/** Arquivo novo ou alterado, já resumido e tokenizado. */
export interface ScannedFile {
  relPath: string
  name: string
  folders: string[]
  fullPath: string
  mtimeMs: number
  ctimeMs: number
  sizeBytes: number
  bytes: number
  content: string
  hasNul: boolean
  title: string
  hook: string
  metaTerms: string[]
  contentTerms: string[]
}

/** Na ordem da varredura: ou o arquivo inteiro, ou "mantenha o que você tem". */
export type ScanEntry = { keep: string } | { file: ScannedFile }

interface Found {
  relPath: string
  name: string
  folders: string[]
  fullPath: string
}

const BATCH = 32

function acceptEntries(entries: Dirent<string>[]): Dirent<string>[] {
  return entries
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((entry) => !entry.name.startsWith('.') && !entry.isSymbolicLink())
}

async function walk(dir: string): Promise<{ rootExists: boolean; found: Found[] }> {
  const found: Found[] = []
  let rootExists = true
  const visit = async (current: string, folders: string[]): Promise<void> => {
    let entries: Dirent<string>[]
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      if (folders.length === 0) rootExists = false
      return
    }
    for (const entry of acceptEntries(entries)) {
      const fullPath = join(current, entry.name)
      if (entry.isDirectory()) await visit(fullPath, [...folders, entry.name])
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        found.push({ relPath: [...folders, entry.name].join('/'), name: entry.name, folders, fullPath })
      }
    }
  }
  await visit(dir, [])
  return { rootExists, found }
}

async function scanOne(item: Found, known: KnownStat | undefined, forced: boolean): Promise<ScanEntry | null> {
  try {
    const stats = await stat(item.fullPath)
    if (
      !forced && known && known.fullPath === item.fullPath && known.mtimeMs === stats.mtimeMs &&
      known.ctimeMs === stats.ctimeMs && known.sizeBytes === stats.size
    ) {
      return { keep: item.relPath }
    }
    const buffer = await readFile(item.fullPath)
    const content = buffer.toString('utf8')
    const { title, hook } = memorySummary(content, item.name)
    const hasNul = content.includes('\0')
    const file: ScannedFile = {
      ...item,
      mtimeMs: stats.mtimeMs,
      ctimeMs: stats.ctimeMs,
      sizeBytes: stats.size,
      bytes: buffer.length,
      content,
      hasNul,
      title,
      hook,
      metaTerms: [],
      contentTerms: []
    }
    if (!hasNul) {
      file.metaTerms = metaTermsOf(file)
      file.contentTerms = normalizedTerms(content)
    }
    return { file }
  } catch {
    // Um arquivo pode sumir ou ficar ilegível durante a varredura.
    return null
  }
}

/**
 * Varre a árvore e entrega os resultados em blocos, na ordem, por `emit` — o
 * main recebe aos poucos e nunca desserializa o acervo inteiro de uma vez.
 */
export async function scanMemoryTree(request: ScanRequest, emit: (entries: ScanEntry[]) => void): Promise<{ rootExists: boolean }> {
  const { rootExists, found } = await walk(request.dir)
  const known = new Map(request.known.map((item) => [item.relPath, item]))
  const forced = new Set(request.forced)
  for (let start = 0; start < found.length; start += BATCH) {
    const batch = await Promise.all(
      found.slice(start, start + BATCH).map((item) => scanOne(item, known.get(item.relPath), forced.has(item.relPath)))
    )
    emit(batch.filter((entry): entry is ScanEntry => entry !== null))
  }
  return { rootExists }
}
