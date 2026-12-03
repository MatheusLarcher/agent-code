import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BackupPendingDto } from '../../../shared/backup'
import type { KeyEntry } from '../collectKeys'
import type { BackupGroup } from '../inventory'
import { keysOfGroup, secretEncodingOf, type SecretEncoding } from '../keyInventory'
import { writeJournal, type RestoreJournal } from './journal'

/**
 * A volta das chaves de configuração (`chaves/<grupo>.json`). Cada chave que o
 * backup traz substitui a daqui; a que ele não traz fica como está. Segredo volta
 * cifrado pelo sistema DESTE computador; se o sistema não cifrar, a chave atual
 * fica e o nome vira pendência — nunca vai gravado em claro.
 */

export interface KeyRestoreContext {
  workDir: string
  journal: RestoreJournal
  readKey(key: string): Promise<string | null>
  writeKey(key: string, raw: string | null): Promise<void>
  encrypt(text: string): string | null
  log(line: string): void
}

const CIPHER_FIELD: Record<SecretEncoding, string> = { config: 'safeStorage', codex: 'enc' }

async function readEntries(novo: string, group: BackupGroup): Promise<Record<string, KeyEntry>> {
  try {
    const parsed = JSON.parse(await readFile(join(novo, 'chaves', `${group}.json`), 'utf8')) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const out: Record<string, KeyEntry> = {}
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      const value = (entry as { value?: unknown } | null)?.value
      if (typeof value === 'string') out[key] = { value, ...((entry as { secret?: unknown }).secret === true ? { secret: true as const } : {}) }
    }
    return out
  } catch {
    return {}
  }
}

/** Anota o valor de antes de cada chave (no disco local, já cifrado pelo sistema como estava). */
async function snapshot(ctx: KeyRestoreContext, keys: readonly string[]): Promise<void> {
  const file = ctx.journal.keys ?? join(ctx.journal.root, 'chaves-antes.json')
  const previous: Record<string, string | null> = ctx.journal.keys ? (JSON.parse(await readFile(file, 'utf8')) as Record<string, string | null>) : {}
  for (const key of keys) if (!Object.hasOwn(previous, key)) previous[key] = await ctx.readKey(key)
  await writeFile(file, JSON.stringify(previous), { encoding: 'utf8', mode: 0o600 })
  ctx.journal.keys = file
  await writeJournal(ctx.workDir, ctx.journal)
}

export async function restoreGroupKeys(ctx: KeyRestoreContext, novo: string, group: BackupGroup): Promise<BackupPendingDto[]> {
  const keys = keysOfGroup(group)
  if (!keys.length) return []
  const entries = await readEntries(novo, group)
  await snapshot(ctx, keys)
  const pending: BackupPendingDto[] = []
  for (const key of keys) {
    const entry = entries[key]
    // Ausente no backup = o outro computador usava o padrão. Não há como "apagar"
    // uma chave pelo app; a daqui fica como está.
    if (!entry) continue
    const encoding = secretEncodingOf(key)
    if (!entry.secret || encoding === null) {
      await ctx.writeKey(key, entry.value)
      continue
    }
    const cipher = ctx.encrypt(entry.value)
    if (cipher === null) {
      ctx.log(`restauração: o sistema não cifrou a chave ${key}; ela ficou como estava`)
      pending.push({ id: `segredo:${key}`, kind: 'segredo', name: key, origin: 'Configurações', command: 'Digite a chave de novo nas Configurações.' })
      continue
    }
    await ctx.writeKey(key, JSON.stringify({ [CIPHER_FIELD[encoding]]: cipher }))
  }
  return pending
}

/** Devolve o valor de antes de cada chave anotada. */
export async function undoKeys(
  journal: RestoreJournal,
  writeKey: (key: string, raw: string | null) => Promise<void>,
  log: (line: string) => void
): Promise<void> {
  if (!journal.keys) return
  let previous: Record<string, string | null>
  try {
    previous = JSON.parse(await readFile(journal.keys, 'utf8')) as Record<string, string | null>
  } catch {
    log('restauração: a cópia das chaves de antes não pôde ser lida')
    return
  }
  for (const [key, raw] of Object.entries(previous)) {
    // Chave que não existia antes: nada a devolver (o app não apaga chave).
    if (raw === null) continue
    await writeKey(key, raw).catch((error: unknown) =>
      log(`restauração: não foi possível devolver a chave ${key}: ${error instanceof Error ? error.message : String(error)}`)
    )
  }
}
