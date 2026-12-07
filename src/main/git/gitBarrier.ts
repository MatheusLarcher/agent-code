import { open, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  GIT_LARGE_BLOCK_BYTES, GIT_LARGE_WARN_BYTES, type GitBlockReason, type GitChangedFile, type GitSaveFile
} from '../../shared/git'
import { scanSecrets } from '../memory/secretScan'
import { runGit, type GitRunner } from '../po/poGit'

/**
 * A barreira antes de salvar (card requisito-barreira-de-segredos), toda no
 * processo principal — a tela só mostra o resultado:
 * 1. pelo nome do arquivo (.env, chaves, credenciais);
 * 2. pelo conteúdo: `scanSecrets` só nas linhas ACRESCENTADAS, com teto;
 * 3. pelo tamanho no disco: > 100 MiB trava, 50–100 MiB avisa.
 * O valor encontrado nunca sai daqui (nem para log): só o tipo.
 */

/** Quanto de cada arquivo a barreira lê (linhas acrescentadas ou arquivo novo). */
export const SCAN_MAX_BYTES = 1024 * 1024
/** Quantos arquivos verificados ao mesmo tempo. */
const PARALLEL = 6

const SECRET_NAME_RULES: readonly RegExp[] = [
  /^\.env$/i,
  /^\.env\.(?!example$|sample$).+$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /^credentials.*\.json$/i,
  /service-account.*\.json$/i
]

export function isSecretFileName(path: string): boolean {
  const name = path.split('/').pop() ?? path
  return SECRET_NAME_RULES.some((rule) => rule.test(name))
}

/** As linhas acrescentadas de um diff unificado (sem os cabeçalhos `+++`). */
export function addedLines(diff: string): string {
  return diff
    .split(/\r?\n/)
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1))
    .join('\n')
}

async function readHead(abs: string, max: number): Promise<string> {
  const handle = await open(abs, 'r')
  try {
    const buffer = Buffer.alloc(max)
    const { bytesRead } = await handle.read(buffer, 0, max, 0)
    const bytes = buffer.subarray(0, bytesRead)
    return bytes.includes(0) ? '' : bytes.toString('utf8') // binário: nada a procurar
  } catch {
    return ''
  } finally {
    await handle.close()
  }
}

/** O texto acrescentado de um arquivo: o arquivo todo se é novo; senão as linhas `+` do diff. */
async function addedText(root: string, file: GitChangedFile, hasCommits: boolean, run: GitRunner): Promise<string> {
  const abs = join(root, file.path)
  if (file.kind === 'untracked' || file.kind === 'added' || !hasCommits) return readHead(abs, SCAN_MAX_BYTES).catch(() => '')
  const diff = await run(root, ['diff', 'HEAD', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=0', '--', file.path], {
    env: { GIT_LITERAL_PATHSPECS: '1' },
    maxBuffer: 8 * SCAN_MAX_BYTES
  }).catch(() => '')
  return addedLines(diff).slice(0, SCAN_MAX_BYTES)
}

export interface BarrierDeps {
  run?: GitRunner
  sizeOf?: (abs: string) => Promise<number | null>
}

const defaultSize = async (abs: string): Promise<number | null> => {
  const info = await stat(abs).catch(() => null)
  return info?.isFile() ? info.size : null
}

export async function checkFile(root: string, file: GitChangedFile, hasCommits: boolean, deps: BarrierDeps = {}): Promise<GitSaveFile> {
  const run = deps.run ?? runGit
  const sizeOf = deps.sizeOf ?? defaultSize
  const block = (blocked: GitBlockReason, extra: Partial<GitSaveFile> = {}): GitSaveFile => ({
    ...file, blocked, large: false, sizeBytes: null, ...extra
  })
  // Arquivo apagado: não tem tamanho nem conteúdo novo.
  if (file.kind === 'deleted') return { ...file, blocked: null, large: false, sizeBytes: null }
  if (isSecretFileName(file.path)) return block('secret-name')
  const size = await sizeOf(join(root, file.path))
  if (size !== null && size > GIT_LARGE_BLOCK_BYTES) return block('too-large', { sizeBytes: size })
  const found = scanSecrets(await addedText(root, file, hasCommits, run))
  if (found.length) return block('secret-content', { secretKind: found[0].kind, sizeBytes: size })
  return { ...file, blocked: null, large: size !== null && size > GIT_LARGE_WARN_BYTES, sizeBytes: size }
}

export async function checkFiles(
  root: string,
  files: readonly GitChangedFile[],
  hasCommits: boolean,
  deps: BarrierDeps = {}
): Promise<GitSaveFile[]> {
  const out: GitSaveFile[] = new Array(files.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < files.length) {
      const index = next++
      out[index] = await checkFile(root, files[index], hasCommits, deps)
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker))
  return out
}
