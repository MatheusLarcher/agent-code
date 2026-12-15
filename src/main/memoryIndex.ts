import { readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import {
  memoryFileIndex,
  memoryFileIndexVersion,
  memoryFileTerms,
  memorySummary,
  normalizedTerms,
  watchedMemoryFileIndex,
  type CachedMemoryFile,
  type MemoryFileIndex
} from './memory/memoryFileCache'

export { memorySummary }

/**
 * Walks the memories folder — including SUBFOLDERS, which the user uses to group
 * memories by context (a `2D/` folder means "these are about 2D"). Both the
 * session hint and the curator's index reconciliation read the tree from here so
 * a memory filed under a folder is never invisible.
 */

export interface MemoryCatalogFile {
  relPath: string
  content: string
  modifiedAtMs: number
  sizeBytes: number
}

export interface MemoryCatalogSnapshot {
  rootDir: string
  files: MemoryCatalogFile[]
  catalog: string
  /** Content fingerprint of the exact files included in this snapshot. */
  filesystemVersion: string
  version: string
}

/** Content signature checked before every user dispatch. It hashes the bodies:
 * cloud sync can preserve both size and timestamp while replacing a memory, and
 * that change must still invalidate the authoritative catalog. The bodies come
 * from the in-memory index (memory/memoryFileCache.ts), which keeps them current
 * — all Markdown files, root index included; symlinks and hidden entries skipped. */
export function memoryCatalogFilesystemVersion(dir: string): string {
  return memoryFileIndexVersion(memoryFileIndex(dir))
}

/**
 * Acima deste número de entradas o índice entra COMPACTO: um índice de ~700 entradas custava dezenas de
 * milhares de tokens em toda conversa, e o seletor já injeta, a cada mensagem, as memórias que importam
 * (docs/REDUCAO-CONSUMO-INJECOES.md, M6). Para voltar ao índice inteiro, suba este valor.
 */
export const COMPACT_CATALOG_ABOVE = 120

const CATALOG_ENTRY = /^- \[/u

/**
 * As linhas do índice raiz que o modelo de fato recebe (sem segredos). Índice pequeno: todas. Índice grande:
 * as entradas da raiz só com título e caminho, e cada pasta (`## nome`) como uma linha com a contagem.
 */
function catalogShownLines(content: string): { lines: string[]; compact: boolean } {
  const all = redactMemorySecrets(content)
    .split(/\r?\n/u)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '')
  if (all.filter((line) => CATALOG_ENTRY.test(line)).length <= COMPACT_CATALOG_ABOVE) return { lines: all, compact: false }
  const lines: string[] = []
  let folder = ''
  let count = 0
  const flush = (): void => {
    if (folder) lines.push(`## ${folder} — ${count} memórias`)
  }
  for (const line of all) {
    if (line.startsWith('<!--')) continue
    const heading = /^##\s+(.+)$/u.exec(line)
    if (heading) {
      flush()
      folder = heading[1]
      count = 0
    } else if (CATALOG_ENTRY.test(line)) {
      if (folder) count++
      else lines.push(line.replace(/(\]\([^)]*\)) — .*$/u, '$1'))
    } else if (!folder) lines.push(line)
  }
  flush()
  return { lines, compact: true }
}

export function renderMemoryCatalog(files: MemoryCatalogFile[], rootDir = ''): string {
  // Only the root index is injected into every conversation. Individual memory
  // files remain available on disk and the model is explicitly given the root
  // folder so it can read one on demand when the task requires it.
  let compact = false
  const entries = files
    .filter((file) => file.relPath.toLowerCase() === 'memory.md')
    .map((file) => {
      const shown = catalogShownLines(file.content)
      compact = shown.compact
      return `--- MEMORY FILE: ${file.relPath} ---\n${shown.lines.join('\n') || '(empty memory file)'}`
    })
  const intro = compact
    ? `This is a COMPACT MEMORY.md index for this user: root entries by title, and each folder with its memory count.
Individual memories are not listed. The memories relevant to each message are injected automatically. If you
suspect stored context that did not come with the conversation, call memory_search (by subject); memory_list
filters by exact text and gives revisions. Saving a new memory is checked against existing ones for you.`
    : `This is the complete MEMORY.md index for this user at conversation startup. The other memory files are
not injected automatically; read them from the configured memories directory when they are relevant.`
  return redactMemorySecrets(`[AUTHORITATIVE PERSISTENT MEMORY CATALOG]
${intro}
The configured memories directory is:
${rootDir || '(not specified)'}
Use the Read tool with this directory and the relative path listed in MEMORY.md to load a complete memory.
A later [PERSISTENT_MEMORY_UPDATE] replaces this entire index; do not combine stale entries with the replacement.

${entries.length > 0 ? entries.join('\n\n') : '(no persistent memory files are currently available)'}
[/AUTHORITATIVE PERSISTENT MEMORY CATALOG]`)
}

/** Every Markdown memory (from the in-memory index) when a conversation starts or the version changed. */
export function createMemoryCatalogSnapshot(dir: string): MemoryCatalogSnapshot {
  const index = memoryFileIndex(dir)
  const files: MemoryCatalogFile[] = index.files
    .filter((file) => !file.hasNul)
    .map((file) => ({ relPath: file.relPath, content: file.content, modifiedAtMs: file.mtimeMs, sizeBytes: file.sizeBytes }))
  const catalog = renderMemoryCatalog(files, dir)
  const filesystemVersion = memoryFileIndexVersion(index)
  return {
    rootDir: dir,
    files,
    catalog,
    filesystemVersion,
    version: filesystemVersion
  }
}

/** As linhas (já sem segredos) do índice raiz MEMORY.md deste snapshot: a base da atualização por diferença. */
export function memoryCatalogIndexLines(snapshot: MemoryCatalogSnapshot): string[] {
  const root = snapshot.files?.find((file) => file.relPath.toLowerCase() === 'memory.md')
  if (!root) return []
  return catalogShownLines(root.content).lines
}

/**
 * Atualização do catálogo só com o que mudou no índice, em vez do catálogo inteiro (que, com centenas de
 * entradas, custava dezenas de milhares de tokens a cada memória salva). `previousLines` são as linhas que a
 * conversa já recebeu (memoryCatalogIndexLines). Devolve '' quando o índice não mudou (só o corpo de uma
 * memória mudou: o corpo nunca vai no catálogo). Sem base anterior, manda o catálogo inteiro como antes.
 */
export function renderMemoryCatalogUpdate(snapshot: MemoryCatalogSnapshot, previousLines?: readonly string[]): string {
  if (previousLines && previousLines.length > 0) {
    const current = memoryCatalogIndexLines(snapshot)
    const before = new Set(previousLines)
    const now = new Set(current)
    const removed = previousLines.filter((line) => !now.has(line))
    const added = current.filter((line) => !before.has(line))
    if (removed.length === 0 && added.length === 0) return ''
    const parts = [
      '[PERSISTENT_MEMORY_UPDATE]',
      'The MEMORY.md index changed after this conversation started. Apply ONLY the changes below to the index you',
      'already have: delete the REMOVED lines, then add the ADDED lines under their folder heading. Everything else',
      'in the earlier catalog is still valid. Do not mention this automatic refresh to the user unless it blocks the task.'
    ]
    if (removed.length > 0) parts.push('', 'REMOVED:', ...removed)
    if (added.length > 0) parts.push('', 'ADDED:', ...added)
    parts.push('[/PERSISTENT_MEMORY_UPDATE]')
    return parts.join('\n')
  }
  return `[PERSISTENT_MEMORY_UPDATE]
Persistent-memory files changed after this conversation started. Replace every earlier persistent-memory
catalog with the complete authoritative snapshot below. Do not mention this automatic refresh to the user
unless it blocks the task.

${snapshot.catalog}
[/PERSISTENT_MEMORY_UPDATE]`
}

export interface MemoryFile {
  /** Path relative to the memories root, always with "/" — e.g. "2D/erp.md". */
  relPath: string
  /** Folder chain that groups it, e.g. ["2D"]. Empty for a root memory. */
  folders: string[]
  title: string
  hook: string
}

const memoryFileLists = new WeakMap<MemoryFileIndex, MemoryFile[]>()

/** A lista de `listMemoryFiles` de uma geração do índice, montada uma vez por geração. */
function memoryFilesOf(index: MemoryFileIndex): MemoryFile[] {
  let list = memoryFileLists.get(index)
  if (!list) {
    list = index.files
      // `.md` minúsculo, como a varredura direta sempre exigiu aqui; o índice da
      // raiz é a saída desta lista, não uma entrada dela.
      .filter((file) => file.name.endsWith('.md') && !(file.folders.length === 0 && file.name === 'MEMORY.md'))
      .map((file) => ({ relPath: file.relPath, folders: file.folders, title: file.title, hook: file.hook }))
    memoryFileLists.set(index, list)
  }
  return list
}

/** Every memory file under `dir`, recursively, sorted by path. Never throws.
 * Served from the in-memory index (memory/memoryFileCache.ts). */
export function listMemoryFiles(dir: string): MemoryFile[] {
  return memoryFilesOf(memoryFileIndex(dir)).slice()
}

/** `sempre: true` (ou `sim`) no frontmatter, em qualquer nível: a memória vai em toda conversa. */
export function isPinnedMemory(content: string): boolean {
  const front = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1]
  return !!front && /^\s*sempre:\s*["']?(?:true|sim)["']?\s*$/im.test(front)
}

const pinnedLists = new WeakMap<MemoryFileIndex, string[]>()

/** As memórias marcadas `sempre`, por caminho; uma varredura por geração do índice. Nunca lança. */
export function pinnedMemoryPaths(dir: string): string[] {
  const index = memoryFileIndex(dir)
  let list = pinnedLists.get(index)
  if (!list) {
    list = memoryFilesOf(index)
      .filter((file) => isPinnedMemory(index.byRelPath.get(file.relPath)?.content ?? ''))
      .map((file) => file.relPath)
    pinnedLists.set(index, list)
  }
  return list.slice()
}

/** Teto das memórias do projeto aberto na 1ª mensagem (as mais importantes primeiro). */
export const PROJECT_MEMORY_MAX = 6

/**
 * As memórias do projeto aberto: o nome do arquivo começa com o nome da pasta do projeto
 * (`C:\GitHub\opti_web` → `opti-web-*.md`, em qualquer pasta de memória). Sem isso, "publica"
 * num projeto não trazia a regra "nunca juntar com a master" nem o jeito de publicar dele: a
 * escolha só via o texto da mensagem (relatório de 15/12/2026). Nunca lança.
 */
export function projectMemoryPaths(dir: string, cwd: string | null | undefined, max = PROJECT_MEMORY_MAX): string[] {
  const slug = (cwd ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)?.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ?? ''
  if (slug.length < 3) return []
  try {
    const index = memoryFileIndex(dir)
    const peso = (relPath: string): number => Number(/^\s*importancia:\s*(\d)/m.exec(index.byRelPath.get(relPath)?.content ?? '')?.[1] ?? 3)
    return memoryFilesOf(index)
      .map((file) => file.relPath)
      .filter((relPath) => {
        const nome = relPath.split('/').at(-1)!.toLowerCase()
        return nome === `${slug}.md` || nome.startsWith(`${slug}-`)
      })
      .sort((a, b) => peso(b) - peso(a) || a.localeCompare(b))
      .slice(0, max)
  } catch {
    return []
  }
}

/** One "- [Title](path) — hook" line, capped so the index stays scannable. */
export function memoryIndexLine(file: MemoryFile): string {
  const prefix = `- [${file.title}](${file.relPath}) — `
  return prefix + file.hook.slice(0, Math.max(20, 155 - prefix.length))
}

/**
 * Legacy compact index used by the curator/tests: the root index verbatim, then
 * a section per subfolder so the grouping the user created remains visible.
 */
export function renderMemoryIndex(dir: string, rootIndex: string): string {
  const grouped = new Map<string, MemoryFile[]>()
  for (const file of listMemoryFiles(dir)) {
    if (file.folders.length === 0) continue
    const key = file.folders.join('/')
    const bucket = grouped.get(key)
    if (bucket) bucket.push(file)
    else grouped.set(key, [file])
  }

  const sections: string[] = []
  for (const [folder, files] of grouped) {
    sections.push(
      `--- Pasta "${folder}" (memórias sobre ${folder}) ---\n${files.map(memoryIndexLine).join('\n')}`
    )
  }

  const root = `--- MEMORY.md (índice da raiz) ---\n${rootIndex || '(nenhuma memória salva na raiz)'}`
  if (sections.length === 0) return root
  return `${root}\n\n${sections.join('\n\n')}`
}

const MAX_SCANNED_MEMORIES = 250
/** Guarda de tamanho: uma memória acima disso é PULADA, nunca cortada ao meio.
 * Injetar meio arquivo é pior que não injetar — o modelo age no que faltou. */
const MAX_MEMORY_BYTES = 64 * 1024
/** Teto de memórias por turno na busca lexical e no TypeSafe. O Haiku tem o
 *  dele (HAIKU_MEMORY_MAX, em memorySelectionHaiku.ts). */
export const MAX_SELECTED_MEMORIES = 10
/** Teto do trecho de UMA memória no prompt, marca de corte inclusa. Uma memória
 * de memory_propose (título, regra, porquê, como aplicar) cabe nisso; o que
 * passa é detalhe, e a marca diz ao agente onde ler o arquivo inteiro. */
export const MAX_MEMORY_EXCERPT_CHARS = 1_500
/** Teto do bloco inteiro do turno, em caracteres (~1,7 mil tokens): umas quatro
 * memórias cortadas no teto acima. É um TETO ABSOLUTO — `maxChars` de quem chama
 * só pode baixá-lo. Memória que estoura o que sobra é pulada (a próxima, menor,
 * ainda pode caber). */
export const MAX_TOTAL_EXCERPT_CHARS = 6_000

/** Memory values belong in the encrypted vault, never in automatic context.
 * Old/manual notes can still contain common credential assignments, so protect
 * the automatic excerpt path even though normal memory_propose writes only a
 * {{secret:name}} reference. */
export function redactMemorySecrets(text: string): string {
  return text
    .replace(/\{\{secret:[^}]+\}\}/giu, '[secret reference withheld]')
    .replace(
      /^(\s*(?:api[_ -]?key|access[_ -]?token|auth(?:orization)?|client[_ -]?secret|password|passwd|secret)\s*[:=]\s*)(\S.*)$/gimu,
      '$1[redacted]'
    )
}

function pathInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

function readRootIndex(dir: string): string {
  const cached = watchedMemoryFileIndex(dir)?.byRelPath.get('MEMORY.md')
  if (cached) return cached.content.trim()
  try {
    return readFileSync(join(dir, 'MEMORY.md'), 'utf8').trim()
  } catch {
    return ''
  }
}

/** O arquivo vale como memória injetável: não vazio, sem NUL e dentro do teto. */
function injectable(file: CachedMemoryFile): boolean {
  return !file.hasNul && file.bytes > 0 && file.bytes <= MAX_MEMORY_BYTES
}

/** Leitura direta do disco, para caminho que o índice não conhece (fora do
 * padrão, link, maiúsculas trocadas no Windows). Mesmas guardas de sempre: o
 * caminho resolvido fica dentro da raiz; vazio, grande demais ou binário é `null`. */
function readMemoryFileFromDisk(dir: string, relPath: string): string | null {
  try {
    const root = realpathSync(dir)
    const full = realpathSync(join(root, ...relPath.split('/')))
    if (!pathInside(root, full)) return null
    const size = statSync(full).size
    if (size === 0 || size > MAX_MEMORY_BYTES) return null
    const body = readFileSync(full, 'utf8')
    return body.includes('\0') ? null : body
  } catch {
    return null
  }
}

export function buildMemoryIndexContext(dir: string): string {
  return renderMemoryIndex(dir, readRootIndex(dir))
}

export interface RankedMemory {
  file: MemoryFile
  /** Body read while scoring. Do not inject it: it can be stale by request time. */
  body: string
  score: number
}

/** Pontuação mínima para um trecho lexical valer a pena no prompt. */
export const MIN_LEXICAL_SCORE = 3

/**
 * Score every candidate memory against this user turn, best first. The only
 * relevance ranker in the app — the TypeSafe selector reuses it as its
 * pre-filter when there are more candidates than `choice` accepts. Never throws.
 *
 * `candidates` defaults to the first `MAX_SCANNED_MEMORIES` files on disk; pass
 * an explicit list to rank a different (or complete) set.
 */
export function rankMemoriesByQuery(dir: string, query: string, candidates?: MemoryFile[]): RankedMemory[] {
  const terms = normalizedTerms(query)
  if (terms.length === 0) return []

  // Corpo e termos vêm do índice em memória; o disco só é tocado para um
  // candidato que o índice não conhece.
  const index = memoryFileIndex(dir)
  if (!index.rootExists) return []

  const ranked: RankedMemory[] = []
  for (const file of candidates ?? memoryFilesOf(index).slice(0, MAX_SCANNED_MEMORIES)) {
    const cached = index.byRelPath.get(file.relPath)
    let body: string | null
    let metadata: string[] | null = null
    let content: { has(term: string): boolean }
    if (cached) {
      if (!injectable(cached)) continue
      body = cached.content
      const cachedTerms = memoryFileTerms(cached)
      // O cabeçalho do candidato é o do índice (o comum): reaproveita os termos.
      if (file.title === cached.title && file.hook === cached.hook && file.folders.join('/') === cached.folders.join('/')) {
        metadata = cachedTerms.meta
      }
      content = cachedTerms.content
    } else {
      body = readMemoryFileFromDisk(dir, file.relPath)
      if (body === null) continue
      content = new Set(normalizedTerms(body))
    }
    metadata ??= normalizedTerms(`${file.folders.join(' ')} ${file.title} ${file.hook} ${file.relPath}`)
    let score = 0
    for (const term of terms) {
      if (metadata.some((value) => value === term)) score += 6
      else if (metadata.some((value) => value.includes(term) || term.includes(value))) score += 3
      if (content.has(term)) score += 1
    }
    ranked.push({ file, body, score })
  }

  ranked.sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath))
  return ranked
}

/** Máximo que um termo da consulta pode somar em rankMemoriesByQuery: 6 (metadado exato) + 1 (corpo). */
const MAX_SCORE_PER_TERM = 7

/**
 * Acima disto, uma memória nova é recusada como possível duplicata (o modelo pode confirmar). Calibrado em
 * 06/12/2026 com as 393 memórias reais, usando título+gancho de cada uma contra as outras: p95 = 0,56, p99 =
 * 0,79; abaixo de 0,65 só há parentes (mesmo assunto, outro cliente/produto); de 0,69 para cima aparecem as
 * duplicatas de verdade (agent code modelos × Sonnet em tudo, papel de parede, foguete do Price).
 */
export const DUPLICATE_MIN_SIMILARITY = 0.65

export interface SimilarMemory {
  relPath: string
  title: string
  hook: string
  /** pontuação ÷ (7 × nº de termos da consulta): 0 a 1. */
  similarity: number
}

/**
 * Memórias parecidas com um texto, pela MESMA busca lexical do app (rankMemoriesByQuery), com a pontuação
 * normalizada pelo tamanho da consulta para poder comparar com um limite (docs/REDUCAO-CONSUMO-INJECOES.md,
 * M7/M8). `exclude` tira o próprio caminho. Nunca lança.
 */
export function similarMemories(dir: string, query: string, options: { exclude?: string; min?: number; limit?: number } = {}): SimilarMemory[] {
  try {
    const terms = normalizedTerms(query)
    if (terms.length === 0) return []
    const max = terms.length * MAX_SCORE_PER_TERM
    return rankMemoriesByQuery(dir, query)
      .filter((match) => match.file.relPath !== options.exclude)
      .map((match) => ({ relPath: match.file.relPath, title: match.file.title, hook: match.file.hook, similarity: match.score / max }))
      .filter((match) => match.similarity >= (options.min ?? 0))
      .slice(0, options.limit ?? 5)
  } catch {
    return []
  }
}

/**
 * The COMPLETE current text of one memory, re-read from disk and redacted.
 *
 * `relPath` is treated as untrusted (it can come back from a remote decision):
 * the resolved path must stay inside the memories root. `null` when it escapes,
 * is unreadable, empty, binary or larger than `MAX_MEMORY_BYTES` — a memory is
 * skipped whole, never truncated.
 */
export function readMemoryBody(dir: string, relPath: string): string | null {
  // Árvore grande: o índice mantido pelo vigia é o atual. Árvore pequena (ou sem
  // índice ainda): um arquivo lido direto custa menos que revarrer a pasta.
  const cached = watchedMemoryFileIndex(dir)?.byRelPath.get(relPath)
  const body = cached ? (injectable(cached) ? cached.content : null) : readMemoryFileFromDisk(dir, relPath)
  if (body === null) return null
  const redacted = redactMemorySecrets(body).trim()
  return redacted || null
}

/** O cabeçalho de uma memória injetada. Um só formato, os dois seletores. */
export function memoryContextBlock(relPath: string, text: string): string {
  return `--- Memória relevante: ${relPath} ---\n${text}`
}

/** A marca no fim de um trecho cortado: o agente lê o arquivo se precisar do resto. */
export function memoryCutMark(relPath: string): string {
  return `\n[…] (memória completa em ${relPath})`
}

/**
 * O trecho de uma memória que vai no prompt: o texto inteiro até
 * `MAX_MEMORY_EXCERPT_CHARS`; acima, cortado (de preferência numa quebra de
 * linha) e com `memoryCutMark`. Determinístico e idempotente — conversationSeed
 * recalcula o mesmo trecho para reconhecer a memória numa mensagem gravada.
 */
export function memoryExcerpt(relPath: string, body: string): string {
  if (body.length <= MAX_MEMORY_EXCERPT_CHARS) return body
  const mark = memoryCutMark(relPath)
  const head = body.slice(0, Math.max(0, MAX_MEMORY_EXCERPT_CHARS - mark.length))
  const newline = head.lastIndexOf('\n')
  return (newline > head.length / 2 ? head.slice(0, newline) : head).trimEnd() + mark
}

/** Uma memória escolhida para o turno: o caminho e o trecho (memoryExcerpt) já redigido. */
export interface MemoryEntry {
  relPath: string
  body: string
}

/** A escolha de memórias de um turno: o bloco, os caminhos e o texto de cada uma. */
export interface ChosenMemories {
  block: string
  relPaths: string[]
  entries: MemoryEntry[]
}

/**
 * Junta memórias em blocos até `maxCount` memórias e `maxChars` caracteres no
 * total (cabeçalhos e separadores inclusos; nunca acima de
 * MAX_TOTAL_EXCERPT_CHARS), na ordem recebida — a do seletor, mais relevante
 * primeiro. Cada `relPath` é relido do disco (`readMemoryBody` redige e recusa o
 * que escapa da pasta) e vira `memoryExcerpt`; o que não cabe no que sobra é
 * pulado e o seguinte ainda é tentado. Nunca lança.
 */
export function assembleMemories(dir: string, relPaths: readonly string[], maxCount = MAX_SELECTED_MEMORIES, maxChars = MAX_TOTAL_EXCERPT_CHARS): ChosenMemories {
  maxChars = Math.min(maxChars, MAX_TOTAL_EXCERPT_CHARS)
  const entries: MemoryEntry[] = []
  const blocks: string[] = []
  const seen = new Set<string>()
  let used = 0
  for (const relPath of relPaths) {
    if (entries.length >= maxCount) break
    if (seen.has(relPath)) continue
    seen.add(relPath)
    const full = readMemoryBody(dir, relPath)
    if (!full) continue
    const body = memoryExcerpt(relPath, full)
    const block = memoryContextBlock(relPath, body)
    const cost = block.length + (blocks.length > 0 ? 2 : 0)
    if (used + cost > maxChars) continue
    used += cost
    blocks.push(block)
    entries.push({ relPath, body })
  }
  return { block: blocks.join('\n\n'), relPaths: entries.map((entry) => entry.relPath), entries }
}

/** As memórias do turno pela busca lexical: até 10, dentro dos tetos de assembleMemories. Nunca lança. */
export function selectMemoriesLexically(dir: string, query: string): ChosenMemories {
  const ranked = rankMemoriesByQuery(dir, query).filter((match) => match.score >= MIN_LEXICAL_SCORE)
  return assembleMemories(dir, ranked.map((match) => match.file.relPath))
}

/** Fresh optional index plus bounded relevant memories for this user turn. Never throws. */
export function buildDynamicMemoryContext(dir: string, query: string, includeIndex = true): string {
  const index = includeIndex ? buildMemoryIndexContext(dir) : ''
  const { block } = selectMemoriesLexically(dir, query)
  if (!block) return index
  return index ? `${index}\n\n${block}` : block
}
