import { randomUUID } from 'node:crypto'
import { copyFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PassphraseKey } from '../../memory/vaultPassphrase'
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
    await rm(join(dir, name), { force: true })
      .then(() => (removed += 1))
      .catch(() => undefined)
  }
  return removed
}

/**
 * Grava `source` (o zip temporário) como `<dir>/<name>`: cópia (ou cifra) para
 * `.partial` e rename. Um arquivo de mesmo nome só é substituído no rename —
 * falha no meio deixa o anterior intacto e nenhum `.partial`.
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
  if (opts.key) {
    // A cifra já grava em `<final>.partial` e renomeia; e apaga a sobra se falhar.
    await opts.encrypt(opts.source, final, opts.key, opts.signal)
  } else {
    const partial = `${final}${PARTIAL_SUFFIX}`
    try {
      opts.signal?.throwIfAborted()
      await copyFile(opts.source, partial)
      opts.signal?.throwIfAborted()
      await rename(partial, final)
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined)
      throw error
    }
  }
  return (await stat(final)).size
}

/** Um arquivo para outro caminho: rename; entre volumes, cópia conferida pelo tamanho e só então apaga a origem. */
async function moveFile(from: string, to: string): Promise<void> {
  try {
    await rename(from, to)
    return
  } catch (error) {
    if (code(error) !== 'EXDEV') throw error
  }
  const partial = `${to}${PARTIAL_SUFFIX}`
  try {
    await copyFile(from, partial)
    const [source, copy] = await Promise.all([stat(from), stat(partial)])
    if (source.size !== copy.size) throw new Error('A cópia ficou com tamanho diferente do original.')
    await rename(partial, to)
  } catch (error) {
    await rm(partial, { force: true }).catch(() => undefined)
    throw error
  }
  await unlink(from)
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
