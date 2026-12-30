import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { basename, resolve } from 'node:path'
import { promisify } from 'node:util'
import { stat } from 'node:fs/promises'
import { StorageError, type ConversationRecord } from './types'

const execFileAsync = promisify(execFile)
const MISSING_PROJECT_FOLDER_MESSAGE = 'A pasta selecionada não existe.'
const SIGNATURE_MISMATCH_MESSAGE = 'A pasta selecionada não corresponde ao projeto desta conversa.'
const PROJECT_ID_MISMATCH_MESSAGE = 'A identidade da pasta selecionada não corresponde ao projeto.'
const PROJECT_IDENTITY_FIELDS = ['projectId', 'projectSignature', 'projectRemoteGit'] as const

export interface ProjectIdentity {
  projectId: string
  signature: string
  remoteGit: string
}

export function normalizeGitRemote(value: string): string {
  const trimmed = value.trim().replace(/\\/g, '/').replace(/\.git\/?$/i, '').replace(/\/$/, '')
  const scp = trimmed.match(/^git@([^:]+):(.+)$/i)
  if (scp) return `${scp[1].toLowerCase()}/${scp[2]}`
  try {
    const url = new URL(trimmed)
    return `${url.hostname.toLowerCase()}${url.pathname}`.replace(/\/$/, '')
  } catch {
    return trimmed.toLowerCase()
  }
}

function uuidFrom(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await execFileAsync('git', ['-C', cwd, ...args], { windowsHide: true, timeout: 5_000 })
  return result.stdout.trim()
}

/** O que o git diz da pasta: endereço normalizado e primeiro commit ('' quando não há). */
export async function readGitFacts(cwd: string): Promise<{ localPath: string; remoteGit: string; rootCommit: string }> {
  const localPath = resolve(cwd)
  const info = await stat(localPath).catch(() => null)
  if (!info?.isDirectory()) throw new StorageError('INVALID_PERSISTED_DATA', MISSING_PROJECT_FOLDER_MESSAGE)
  let remoteGit = ''
  let rootCommit = ''
  try {
    remoteGit = normalizeGitRemote(await git(localPath, ['remote', 'get-url', 'origin']))
  } catch {
    // A local-only repository still gets a stable identity from its root commit.
  }
  try {
    rootCommit = await git(localPath, ['rev-list', '--max-parents=0', 'HEAD'])
    rootCommit = rootCommit.split(/\r?\n/, 1)[0]
  } catch {
    // Non-Git folders require an explicit mapping on every installation.
  }
  return { localPath, remoteGit, rootCommit }
}

/** A conta da identidade, separada da leitura do git: com o endereço antigo e o primeiro commit
 *  de um clone renomeado, dá o mesmo projectId de antes (acharPastas.ts). */
export function identityFromGit(remoteGit: string, rootCommit: string, localPath: string): ProjectIdentity {
  const material = remoteGit || rootCommit
    ? `git:${remoteGit}\nroot:${rootCommit}`
    : `manual-folder:${basename(localPath).toLocaleLowerCase('en-US')}`
  const signature = createHash('sha256').update(material).digest('hex')
  return { projectId: uuidFrom(`agent-code-project:${signature}`), signature, remoteGit }
}

export async function resolveProjectIdentity(cwd: string): Promise<ProjectIdentity> {
  const { localPath, remoteGit, rootCommit } = await readGitFacts(cwd)
  return identityFromGit(remoteGit, rootCommit, localPath)
}

/**
 * As identidades que ESTA pasta já teve e deixou para trás: antes do `git init` (o nome da
 * pasta) e antes do `origin` (só o primeiro commit). O primeiro commit e o `remote add` trocam
 * o projectId; o que foi gravado antes continua sendo deste projeto. Nunca traz a atual.
 */
export async function formerProjectIds(cwd: string): Promise<string[]> {
  const { localPath, remoteGit, rootCommit } = await readGitFacts(cwd)
  const current = identityFromGit(remoteGit, rootCommit, localPath).projectId
  const former = [identityFromGit('', '', localPath), identityFromGit('', rootCommit, localPath), identityFromGit(remoteGit, '', localPath)]
  return [...new Set(former.map((identity) => identity.projectId))].filter((id) => id !== current)
}

export function isMissingProjectFolderError(cause: unknown): boolean {
  return cause instanceof StorageError &&
    cause.code === 'INVALID_PERSISTED_DATA' &&
    cause.message === MISSING_PROJECT_FOLDER_MESSAGE
}

export function isProjectIdentityMismatchError(cause: unknown): boolean {
  return cause instanceof StorageError &&
    cause.code === 'INVALID_PERSISTED_DATA' &&
    (cause.message === SIGNATURE_MISMATCH_MESSAGE || cause.message === PROJECT_ID_MISMATCH_MESSAGE)
}

/** Mesma pasta depois de `resolve()`; no Windows sem diferenciar maiúsculas. */
export function sameProjectFolder(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const left = resolve(a)
  const right = resolve(b)
  return platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

export function withoutProjectIdentity(payload: ConversationRecord): ConversationRecord {
  const result = { ...payload }
  for (const field of PROJECT_IDENTITY_FIELDS) delete result[field]
  return result
}

/**
 * An existing legacy conversation can retain a device-local cwd whose folder
 * was moved or deleted. Updating its history is still safe when the renderer
 * sends that exact persisted cwd back; project identity remains immutable and
 * a new or changed invalid path is rejected.
 */
export function preserveProjectIdentityForMissingPersistedWrite(
  payload: ConversationRecord,
  persisted?: ConversationRecord
): ConversationRecord {
  if (typeof payload.cwd !== 'string' || !payload.cwd.trim()) return payload
  if (typeof persisted?.cwd !== 'string' ||
    persisted.cwd !== payload.cwd ||
    persisted.id !== payload.id) {
    throw new StorageError('INVALID_PERSISTED_DATA', MISSING_PROJECT_FOLDER_MESSAGE)
  }
  const result = { ...payload }
  for (const field of PROJECT_IDENTITY_FIELDS) {
    if (persisted[field] === undefined) delete result[field]
    else result[field] = persisted[field]
  }
  return result
}

/** `resolve` injetável: a fila de gravação guarda a identidade por pasta em vez de
 *  rodar dois `git` a cada gravação. */
export async function attachProjectIdentity(
  payload: ConversationRecord,
  resolve: (cwd: string) => Promise<ProjectIdentity> = resolveProjectIdentity
): Promise<ConversationRecord> {
  if (typeof payload.cwd !== 'string' || !payload.cwd.trim()) return payload
  const identity = await resolve(payload.cwd)
  if (typeof payload.projectSignature === 'string' && payload.projectSignature !== identity.signature) {
    throw new StorageError('INVALID_PERSISTED_DATA', SIGNATURE_MISMATCH_MESSAGE)
  }
  if (typeof payload.projectId === 'string' && payload.projectId !== identity.projectId) {
    throw new StorageError('INVALID_PERSISTED_DATA', PROJECT_ID_MISMATCH_MESSAGE)
  }
  return {
    ...payload,
    projectId: identity.projectId,
    projectSignature: identity.signature,
    ...(identity.remoteGit ? { projectRemoteGit: identity.remoteGit } : {})
  }
}

/**
 * Legacy conversations may reference a project folder that was moved or deleted.
 * That is missing device-local state, not corrupt shared history: migrate the
 * conversation without a project mapping and let the renderer request a folder.
 */
export async function attachProjectIdentityForMigration(payload: ConversationRecord): Promise<ConversationRecord> {
  if (typeof payload.cwd !== 'string' || !payload.cwd.trim()) return payload
  if (!(await stat(resolve(payload.cwd)).catch(() => null))?.isDirectory()) return payload
  return attachProjectIdentity(payload)
}
