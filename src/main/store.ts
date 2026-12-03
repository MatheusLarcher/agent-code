import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isReadableDb, quarantineDb, writeDbAtomically } from './atomicDb'
import { variantProfile } from './appVariant'
import { devDataDir } from './devDataDir'
import { migrateLegacyStorage, moveSyncData } from './storageMigration'
import { FIXED_DATA_DIRNAME, resolveDataDir, type TransitionResult } from './dataTransition'
import { machineLocalDir } from './machineLocalDir'

/**
 * Persistence layout (per user, NOT per project):
 *
 *  ~/.agent-code/location.json      ← pointer: ONLY the path of the cache folder
 *  <chosen>/agent-code/             ← cache folder (name fixed = the project name)
 *    ├─ agent-code.db               ← SQLite: all system data (config, android token,
 *    │                                 conversations…) as a simple key→JSON store
 *    ├─ memories/                   ← .md files of the persistent per-user memory
 *                                     (MEMORY.md index + one fact per <slug>.md)
 *    └─ skills/                     ← active skills exposed to every agent session
 *
 * SQLite is the built-in node:sqlite (no native/npm dependency), so no native
 * libraries land in the cache.
 *
 * IMPORTANT — file handles are NOT kept open. Every read/write opens the db, runs,
 * and CLOSES it again (see `withDb`). This way the .db file is never locked while the
 * app is idle, so the user can keep the cache folder inside OneDrive/Google Drive and
 * those clients can back it up without the app having to be closed. We also force the
 * rollback journal (`journal_mode = DELETE`) so no `-wal`/`-shm` side files linger
 * holding a handle between operations.
 */

// Na variante Homol: `agent-code-homol` e `~/.agent-code-homol` (appVariant.ts).
// Lidos na avaliação, depois de devDataDirBoot.ts ter fixado a variante.
const APP_DIRNAME = variantProfile().dirName
const POINTER_NAME = variantProfile().homeDirName

/** O ponteiro da pasta de dados; numa instância isolada de desenvolvimento
 *  (`devDataDir`), dentro dela — nunca o `~/.agent-code` real. */
function pointerPaths(): { dir: string; file: string } {
  const dir = join(devDataDir() ?? homedir(), POINTER_NAME)
  return { dir, file: join(dir, 'location.json') }
}
/** Name of the (legacy, still-global) db: config/token/usage-limits — and, until
 *  migrated, the old single-blob conversations key. Exported so `projectStore.ts`
 *  can locate it for the one-time migration without duplicating the literal. */
export const DB_NAME = 'agent-code.db'

/** Path of the active cache folder. Resolved lazily from the pointer on first use. */
let cacheDir = ''
/** Como a pasta de dados desta abertura foi decidida (dataTransition.ts). */
let transition: TransitionResult | null = null
const transitionLog: string[] = []

export interface CacheInfo {
  /** Absolute path of the active cache folder (…/agent-code). */
  dir: string
  /** Absolute path of the SQLite database inside it. */
  dbPath: string
  /** Absolute path of the memories folder inside it. */
  memoriesDir: string
  /** Absolute path of the active skills folder inside it. */
  skillsDir: string
  /** Machine-local root (never synced) for the db, caches, logs and backups —
   *  everything that changes often stays out of `dir`. */
  localDir: string
  /** A pasta antiga ("Salvar dados"), de onde os dados foram copiados; os backups
   *  antigos do banco continuam nela. null numa instalação que nunca teve uma. */
  legacyDir: string | null
  /** A cópia para a pasta local não conferiu e o app segue na pasta antiga. */
  transitionError: string | null
}

/** Default cache folder before the user picks one: Documents/agent-code. */
function defaultCacheDir(): string {
  const dev = devDataDir()
  if (dev) return join(dev, APP_DIRNAME)
  let docs = ''
  try {
    docs = app.getPath('documents')
  } catch {
    docs = homedir()
  }
  return join(docs, APP_DIRNAME)
}

function readPointer(): string {
  try {
    const raw = readFileSync(pointerPaths().file, 'utf8')
    const parsed = JSON.parse(raw) as { cacheDir?: string }
    return typeof parsed.cacheDir === 'string' ? parsed.cacheDir : ''
  } catch {
    return ''
  }
}

function writePointer(dir: string): void {
  try {
    const pointer = pointerPaths()
    mkdirSync(pointer.dir, { recursive: true })
    writeFileSync(pointer.file, JSON.stringify({ cacheDir: dir }, null, 2), 'utf8')
  } catch {
    /* best-effort — if we can't persist the pointer, we still run this session */
  }
}

function localDataDir(): string {
  return join(app.getPath('userData'), 'agent-code-local')
}

function dbPath(_dir: string): string {
  return join(localDataDir(), DB_NAME)
}

/**
 * Create the cache folder structure and the db schema, then close the db. Opening
 * here is transient on purpose — see the file header: we never hold the handle.
 */
function prepare(dir: string): void {
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(dir, 'memories'), { recursive: true })
  mkdirSync(join(dir, 'skills'), { recursive: true })
  // A damaged db here would throw on every open and leave the app unusable at
  // startup. Set it aside (never deleted) and start a fresh one instead.
  if (existsSync(dbPath(dir)) && !isReadableDb(dbPath(dir))) quarantineDb(dbPath(dir))
  const db = new DatabaseSync(dbPath(dir))
  try {
    // Rollback journal (no persistent -wal/-shm) so the folder is a clean,
    // self-contained .db when idle — friendly to cloud-sync backup.
    db.exec('PRAGMA journal_mode = DELETE')
    db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  } finally {
    try {
      db.close()
    } catch {
      /* already closed */
    }
  }
}

/**
 * Initialize the store. A pasta de dados é a local fixa (`<raiz local>/dados`); na
 * primeira abertura desta versão a pasta antiga (a do ponteiro, ou Documents/agent-code)
 * é COPIADA para lá e conferida — a origem nunca é apagada (dataTransition.ts).
 * Idempotent and lazily called by the kv helpers, so call order doesn't matter.
 * Does NOT keep any db handle open.
 */
export function initStore(): void {
  if (cacheDir) return
  const saved = readPointer()
  const fallback = defaultCacheDir()
  const legacy = saved || (existsSync(fallback) ? fallback : '')
  // SQLite/config are local: os .db que ainda estiverem na pasta antiga vêm para cá.
  migrateLegacyStorage({ legacyRoot: legacy || fallback, localRoot: localDataDir() })
  transition = resolveDataDir({
    fixedDir: join(machineLocalDir(), FIXED_DATA_DIRNAME),
    legacyDir: legacy || null,
    log: (line) => void transitionLog.push(line)
  })
  cacheDir = transition.dir
  prepare(cacheDir)
  // O ponteiro continua apontando para a pasta antiga: uma versão anterior do app
  // (ou o outro PC) segue achando os dados dela. Só é regravado se a cópia falhou
  // e o app ficou na pasta antiga, como era antes.
  if (transition.status === 'falhou') writePointer(cacheDir)
  if (!saved && transition.status === 'nova') migrateLegacyConfig()
}

/** As linhas que a transição escreveu na abertura (o log do app ainda não existia). */
export function takeTransitionLog(): string[] {
  ensureDir()
  return transitionLog.splice(0)
}

function ensureDir(): string {
  if (!cacheDir) initStore()
  return cacheDir
}

/**
 * Open the db, run `fn`, and ALWAYS close it before returning — releasing the OS
 * file handle so the .db isn't locked between operations. This is what lets a
 * cloud-sync client (OneDrive/Drive) back the folder up while the app is running.
 */
function withDb<T>(fn: (db: DatabaseSync) => T): T {
  const dir = ensureDir()
  const db = new DatabaseSync(dbPath(dir))
  try {
    db.exec('PRAGMA journal_mode = DELETE')
    return fn(db)
  } finally {
    try {
      db.close()
    } catch {
      /* already closed */
    }
  }
}

// ---- key→value (value is always a JSON string) ----------------------------

export function kvGet(key: string): string | null {
  return withDb((db) => {
    const row = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value?: string } | undefined
    return row?.value ?? null
  })
}

/** Writes go through a temp copy that then replaces the file in one step — a
 *  cloud-sync client (or a power loss) catching an in-place write mid-flight is
 *  what leaves a "malformed" database behind. `seed` keeps the other keys. */
export function kvSet(key: string, value: string): void {
  const dir = ensureDir()
  writeDbAtomically(
    dbPath(dir),
    (db) =>
      void db
        .prepare('INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run(key, value),
    { seed: true }
  )
}

// ---- cache folder management ----------------------------------------------

export function getCacheInfo(): CacheInfo {
  const dir = ensureDir()
  return {
    dir,
    dbPath: dbPath(dir),
    memoriesDir: join(dir, 'memories'),
    skillsDir: join(dir, 'skills'),
    localDir: localDataDir(),
    legacyDir: transition?.from ?? null,
    transitionError: transition?.status === 'falhou' ? (transition.error ?? 'erro desconhecido') : null
  }
}

/**
 * Point the store at a new cache folder and reload from it. The folder name is
 * always `agent-code`: if the user picks a folder already named that, it's used
 * as-is; otherwise an `agent-code` subfolder is created inside the chosen path.
 *
 * If the target already has cache data (the agent-code.db and/or any `.md`
 * memory), it's simply loaded as-is — nothing is moved, so existing data there is
 * never clobbered. ONLY when the target has none of those files do we move ALL
 * files from the current cache folder into it (db + memories + anything else), so
 * the user's data follows them to the new, empty location.
 *
 * No db handle is held open during the move — kv operations open/close per call —
 * so the .db file is free to be renamed/copied.
 */
export function setCacheDir(chosen: string): CacheInfo {
  const from = ensureDir()
  const target = basename(chosen) === APP_DIRNAME ? chosen : join(chosen, APP_DIRNAME)

  // Same folder selected → nothing to do.
  if (resolve(target) === resolve(from)) return getCacheInfo()

  mkdirSync(target, { recursive: true })
  // The selected folder is a sync root: only these two trees are portable.
  moveSyncData(from, target)

  prepare(target) // ensure schema (no-op if the db was moved/already present)
  cacheDir = target
  writePointer(target)
  return getCacheInfo()
}

// ---- one-time migration from the old settings.json -------------------------

function migrateLegacyConfig(): void {
  try {
    const legacy = join(app.getPath('userData'), 'settings.json')
    if (!existsSync(legacy)) return
    if (kvGet('config')) return // already have config in the db
    const raw = readFileSync(legacy, 'utf8')
    JSON.parse(raw) // validate it's JSON before storing
    kvSet('config', raw)
  } catch {
    /* no legacy file or unreadable — nothing to migrate */
  }
}
