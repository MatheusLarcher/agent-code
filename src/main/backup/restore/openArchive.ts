import { randomUUID } from 'node:crypto'
import { mkdir, rm, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { EncryptedBackupError, decryptFile, decryptFileWithKey, isEncryptedBackup } from '../crypto/encryptedFile'
import { BackupError } from '../errors'
import type { BackupManifest } from '../manifest'
import { readBackupManifest, verifyBackup } from '../zipReader'
import type { InspectDeps } from './types'

/**
 * Abre um arquivo de backup escolhido pelo usuário: decifra para uma pasta
 * local (se for `.zip.acenc`), lê o manifesto e confere o conteúdo inteiro.
 * Toda falha vira `OpenError` com a frase da tela.
 */

export class OpenError extends Error {
  constructor(
    message: string,
    /** Falta a senha, ou a digitada não abre. */
    readonly needsPassword = false
  ) {
    super(message)
    this.name = 'OpenError'
  }
}

export interface OpenedBackup {
  /** O caminho escolhido. */
  source: string
  name: string
  sizeBytes: number
  encrypted: boolean
  /** O zip em claro (o próprio arquivo, ou a cópia decifrada em `tempDir`). */
  plain: string
  /** A cópia decifrada, a apagar no fim; `null` = o arquivo já era um zip. */
  temp: string | null
  manifest: BackupManifest
}

const PASSWORD_NEEDED = 'Este arquivo está protegido por senha. Digite a senha do backup.'

/** A frase da tela para um erro qualquer ao abrir. */
export function openErrorOf(error: unknown): OpenError {
  if (error instanceof OpenError) return error
  if (error instanceof EncryptedBackupError) return new OpenError(error.message, error.code === 'SENHA_INCORRETA')
  if (error instanceof BackupError) return new OpenError(error.message)
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT') return new OpenError('O arquivo não foi encontrado. Ele pode ter sido movido ou apagado.')
  if (code === 'EACCES' || code === 'EPERM') return new OpenError('Sem permissão para ler este arquivo.')
  if (code === 'ENOSPC') return new OpenError('Não há espaço livre no disco para abrir o backup.')
  return new OpenError('O arquivo não pôde ser aberto. Ele pode estar corrompido ou não ser um backup do Agent Code.')
}

const isWrongPassword = (error: unknown): boolean => error instanceof EncryptedBackupError && error.code === 'SENHA_INCORRETA'

/** Decifra com a chave guardada neste PC e, se ela não abrir, com a senha digitada. */
async function decrypt(deps: InspectDeps, file: string, target: string, password: string | undefined): Promise<void> {
  const stored = deps.backupKey()
  if (stored) {
    try {
      await decryptFileWithKey(file, target, stored.key)
      return
    } catch (error) {
      await rm(target, { force: true }).catch(() => undefined)
      if (!isWrongPassword(error)) throw error
    }
  }
  if (password === undefined || password === '') throw new OpenError(PASSWORD_NEEDED, true)
  try {
    await decryptFile(file, target, password)
  } catch (error) {
    await rm(target, { force: true }).catch(() => undefined)
    throw error
  }
}

/**
 * Abre e confere um arquivo. Em falha, nada fica em `tempDir`; no sucesso, quem
 * chamou apaga `temp` (com `closeBackup`).
 */
export async function openBackup(
  deps: InspectDeps,
  file: string,
  password: string | undefined,
  options: { verify: boolean }
): Promise<OpenedBackup> {
  let temp: string | null = null
  try {
    const info = await stat(file)
    if (!info.isFile()) throw new OpenError('O caminho escolhido não é um arquivo.')
    const encrypted = await isEncryptedBackup(file)
    let plain = file
    if (encrypted) {
      const dir = deps.workDir()
      await mkdir(dir, { recursive: true })
      temp = join(dir, `aberto-${randomUUID()}.zip`)
      await decrypt(deps, file, temp, password)
      plain = temp
    }
    const manifest = await readBackupManifest(plain)
    if (options.verify) await verifyBackup(plain)
    return { source: file, name: basename(file), sizeBytes: info.size, encrypted, plain, temp, manifest }
  } catch (error) {
    if (temp) await rm(temp, { force: true }).catch(() => undefined)
    throw openErrorOf(error)
  }
}

export async function closeBackup(opened: Pick<OpenedBackup, 'temp'>): Promise<void> {
  if (opened.temp) await rm(opened.temp, { force: true }).catch(() => undefined)
}

/** Dois arquivos só servem juntos se forem os dois de uma mesma geração. */
export function pairProblem(manifests: readonly BackupManifest[]): string | null {
  if (manifests.length < 2) return null
  const [a, b] = manifests
  if (a.archive === b.archive) return 'Os dois arquivos são do mesmo tipo. Escolha o arquivo de Conversas e o do Restante do mesmo backup.'
  if (a.backupId !== b.backupId) return 'Os dois arquivos são de backups diferentes. Escolha os dois arquivos do mesmo backup.'
  return null
}
