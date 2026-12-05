import { existsSync } from 'node:fs'

/**
 * Qual executável do git o app usa. Padrão: `git` do PATH.
 *
 * No Windows, depois de instalar o git pelo winget, o PATH do app que já está
 * aberto não muda — o `git` do PATH continua faltando até reiniciar. Por isso,
 * quando o `git` falha com ENOENT, o executor tenta uma vez o caminho padrão do
 * instalador (Git for Windows) e passa a usar ele.
 */

export const WINDOWS_GIT_PATHS: readonly string[] = [
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
]

let current = 'git'

export function gitBinary(): string {
  return current
}

/** Para o teste e para depois de instalar. */
export function setGitBinary(path: string): void {
  current = path
}

/**
 * Procura o git fora do PATH (só Windows). Achou: passa a usar e devolve o
 * caminho; não achou: null e nada muda.
 */
export function findGitOutsidePath(
  platform: NodeJS.Platform = process.platform,
  exists: (p: string) => boolean = existsSync
): string | null {
  if (platform !== 'win32') return null
  const found = WINDOWS_GIT_PATHS.find((p) => exists(p)) ?? null
  if (found) current = found
  return found
}

export function isMissingGitError(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}
