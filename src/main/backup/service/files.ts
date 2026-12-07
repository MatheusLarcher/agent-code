import { randomUUID } from 'node:crypto'
import { copyFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PassphraseKey } from '../../memory/vaultPassphrase'
import { retryBusy } from './busyRetry'
import { isOrphanPartial, parseBackupName, PARTIAL_SUFFIX, type ParsedBackupName } from './names'

/**
 * O que o serviço faz no disco do usuário: gravar um arquivo (sempre por
 * `.partial` + rename), listar os backups de uma pasta, mover entre pastas sem
 * perder nada e limpar sobras de gravações interrompidas.
 */

export type EncryptFn = (source: string, target: string, key: PassphraseKey, signal?: AbortSignal) => Promise<void>

export interface BackupFileOnDisk extends ParsedBackupName {
  path: string
  sizeBytes: number
  modifiedAt: number
}

const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code

const PROBE_PREFIX = '.agentcode-teste-'
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

/**
 * A pasta existe, é pasta e aceita um arquivo novo (no Windows, `access(W_OK)` não diz isso).
 * O que decide é CRIAR o arquivo de teste. Apagá-lo é só limpeza: pasta montada por FUSE
 * (Nuvra, Google Drive) pode recusar a remoção logo após o fechamento ("recurso ocupado")
 * e isso não torna a pasta inacessível. A sobra de hoje é apagada no próximo teste.
 */
export async function probeWritable(dir: string, retryMs = 300): Promise<boolean> {
  try {
    if (!(await stat(dir)).isDirectory()) return false
    await writeFile(join(dir, `${PROBE_PREFIX}${randomUUID()}`), '')
  } catch {
    return false
  }
  await removeProbes(dir, retryMs)
  return true
}

/** Apaga os arquivos de teste da pasta (inclusive sobras antigas); falha não é erro. */
async function removeProbes(dir: string, retryMs: number): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const left = await readdir(dir).then((names) => names.filter((n) => n.startsWith(PROBE_PREFIX))).catch(() => [])
    const failed = (await Promise.all(left.map((n) => rm(join(dir, n), { force: true }).then(() => false, () => true)))).some(Boolean)
    if (!failed) return
    await sleep(retryMs)
  }
}

/** Os arquivos com nome de backup da pasta; pasta ausente = nenhum. */
export async function listBackupFiles(dir: string): Promise<BackupFileOnDisk[]> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (error) {
    if (code(error) === 'ENOENT' || code(error) === 'ENOTDIR') return []
    throw error
  }
  const found: BackupFileOnDisk[] = []
  for (const name of names) {
    const parsed = parseBackupName(name)
    if (!parsed) continue
    const path = join(dir, name)
    try {
      const info = await stat(path)
      if (info.isFile()) found.push({ ...parsed, path, sizeBytes: info.size, modifiedAt: info.mtimeMs })
    } catch {
      // Sumiu entre o readdir e o stat: fica de fora.
    }
  }
  return found
}

/** Apaga as sobras `.partial` de gravações interrompidas; devolve quantas. */
export async function removeOrphanPartials(dir: string): Promise<number> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch {
    return 0
  }
  let removed = 0
  for (const name of names.filter(isOrphanPartial)) {
    await retryBusy(() => rm(join(dir, name), { force: true }))
      .then(() => (removed += 1))
      .catch(() => undefined)
  }
  return removed
}

/**
 * Grava `source` (o zip temporário, no disco local) como `<dir>/<name>`. Todo o trabalho
 * pesado (a cifra) acontece na pasta local do `source`; a pasta escolhida só recebe a
 * cópia pronta em `.partial` e o rename no fim. Pasta na nuvem (FUSE) não vê arquivo pela
 * metade, e o "ocupado" passageiro dela no rename/remoção é repetido (`retryBusy`).
 * Um arquivo de mesmo nome só é substituído no rename — falha no meio deixa o anterior
 * intacto e nenhum `.partial`.
 */
export async function writeBackupFile(opts: {
  source: string
  dir: string
  name: string
  key: PassphraseKey | null
  encrypt: EncryptFn
  signal?: AbortSignal
}): Promise<number> {
  const final = join(opts.dir, opts.name)
  // Cifrado: vira um arquivo local ao lado do zip (a cifra grava `.partial` e renomeia ali).
  const ready = opts.key ? `${opts.source}.cifrado` : opts.source
  try {
    if (opts.key) await opts.encrypt(opts.source, ready, opts.key, opts.signal)
    // O tamanho vem da cópia conferida: logo após o rename o FUSE pode não achar o arquivo.
    return await placeFile(ready, final, opts.signal)
  } finally {
    if (opts.key) await rm(ready, { force: true }).catch(() => undefined)
  }
}

/** Copia `from` (local) para `<to>.partial`, confere o tamanho e renomeia para `to`; devolve o tamanho. */
async function placeFile(from: string, to: string, signal?: AbortSignal): Promise<number> {
  const partial = `${to}${PARTIAL_SUFFIX}`
  try {
    signal?.throwIfAborted()
    await copyFile(from, partial)
    signal?.throwIfAborted()
    const [source, copy] = await Promise.all([stat(from), stat(partial)])
    if (source.size !== copy.size) throw new Error('A cópia ficou com tamanho diferente do original.')
    await retryBusy(() => rename(partial, to))
    return source.size
  } catch (error) {
    await retryBusy(() => rm(partial, { force: true })).catch(() => undefined)
    throw error
  }
}

/** Um arquivo para outro caminho: rename; entre volumes, cópia conferida pelo tamanho e só então apaga a origem. */
async function moveFile(from: string, to: string): Promise<void> {
  try {
    await retryBusy(() => rename(from, to))
    return
  } catch (error) {
    if (code(error) !== 'EXDEV') throw error
  }
  await placeFile(from, to)
  await retryBusy(() => unlink(from))
}

export interface MoveReport {
  moved: number
  /** Ficaram na origem porque o destino já tinha um de mesmo nome, igual ou mais novo. */
  kept: string[]
}

/**
 * Leva todos os arquivos de backup de `from` para `to`. Nunca sobrescreve um
 * arquivo de mesmo nome mais novo (ou da mesma idade) no destino: esse fica, e o
 * da origem também. Falha no meio desfaz o que já foi movido (melhor esforço) e
 * rejeita — nenhum arquivo se perde.
 */
export async function moveBackups(from: string, to: string): Promise<MoveReport> {
  const sources = await listBackupFiles(from)
  const existing = new Map((await listBackupFiles(to)).map((file) => [file.name, file]))
  const done: Array<{ from: string; to: string }> = []
  const kept: string[] = []
  try {
    for (const file of sources) {
      const there = existing.get(file.name)
      if (there && there.modifiedAt >= file.modifiedAt) {
        kept.push(file.name)
        continue
      }
      const target = join(to, file.name)
      await moveFile(file.path, target)
      done.push({ from: file.path, to: target })
    }
  } catch (error) {
    for (const step of done.reverse()) await moveFile(step.to, step.from).catch(() => undefined)
    throw error
  }
  return { moved: done.length, kept }
}
