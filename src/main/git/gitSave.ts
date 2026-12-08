import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import {
  deterministicCommitMessage, GIT_SAVE_MAX_FILES, type GitCommitResult, type GitPrepareSaveResult, type GitSaveFile
} from '../../shared/git'
import { runGit, type GitRunner } from '../po/poGit'
import { checkFiles, type BarrierDeps } from './gitBarrier'
import { withLineCounts } from './gitLineCounts'
import { readRepo } from './gitState'

/**
 * A janela de salvar no processo principal: o que mudou (já passado pela
 * barreira) e o commit SÓ dos arquivos marcados. A tela não é confiável: o
 * commit refaz a barreira e só aceita caminhos que estão mesmo alterados.
 */

const COMMIT_TIMEOUT_MS = 120_000
const CO_AUTHORED = /^\s*co-authored-by:.*$/gim

export async function prepareSave(cwd: string, deps: BarrierDeps = {}): Promise<GitPrepareSaveResult> {
  const run = deps.run ?? runGit
  const snap = await readRepo(cwd, run)
  if (!('state' in snap)) {
    const error = snap.kind === 'missing-git' ? 'O git não está instalado nesta máquina.' : 'Esta pasta não é um projeto com git.'
    return { ok: false, state: snap, error }
  }
  const files = snap.files.slice(0, GIT_SAVE_MAX_FILES)
  const checked = await checkFiles(snap.state.root, files, snap.state.hasCommits, deps)
  const counted = await withLineCounts(snap.state.root, checked, snap.state.hasCommits, run).catch(() => checked)
  return {
    ok: true,
    state: snap.state,
    files: counted,
    message: deterministicCommitMessage(checked.filter((f) => !f.blocked).map((f) => f.path)),
    truncated: snap.files.length > files.length
  }
}

/** Sem `Co-Authored-By` e sem espaço sobrando. */
export function cleanCommitMessage(message: string): string {
  return message.replace(CO_AUTHORED, '').replace(/\n{3,}/g, '\n\n').trim()
}

/** Conta do GitHub conectada: login e ID (de `GET /user`), para o e-mail privado. */
export interface GithubIdentity {
  login: string
  id: number
}

/**
 * Nome e e-mail só deste commit quando o git da máquina não tem (nunca grava
 * config). Com o GitHub conectado: o login e `ID+login@users.noreply.github.com`
 * (o e-mail privado do GitHub); sem conta: o usuário do sistema.
 */
export async function identityArgs(
  root: string, run: GitRunner, systemUser = safeUser(), github: GithubIdentity | null = null
): Promise<string[]> {
  const get = (key: string): Promise<string> => run(root, ['config', '--get', key]).then((v) => v.trim()).catch(() => '')
  const [name, email] = await Promise.all([get('user.name'), get('user.email')])
  const args: string[] = []
  if (!name) args.push('-c', `user.name=${github?.login ?? systemUser}`)
  if (!email) {
    args.push('-c', github
      ? `user.email=${github.id}+${github.login}@users.noreply.github.com`
      : `user.email=${systemUser.replace(/[^A-Za-z0-9._-]/g, '') || 'usuario'}@agent-code.local`)
  }
  return args
}

function safeUser(): string {
  try {
    return userInfo().username || 'usuario'
  } catch {
    return 'usuario'
  }
}

export interface CommitDeps extends BarrierDeps {
  systemUser?: string
  /** Conta do GitHub conectada (só login e ID; o token não entra aqui). */
  githubIdentity?: () => Promise<GithubIdentity | null>
}

export async function commitFiles(cwd: string, files: readonly string[], message: string, deps: CommitDeps = {}): Promise<GitCommitResult> {
  const run = deps.run ?? runGit
  const text = cleanCommitMessage(message)
  if (!text) return { ok: false, error: 'Escreva uma descrição do que foi feito.' }
  const prepared = await prepareSave(cwd, deps)
  if (!prepared.ok) return { ok: false, error: prepared.error }
  const byPath = new Map(prepared.files.map((f) => [f.path, f]))
  const chosen: GitSaveFile[] = []
  for (const path of new Set(files)) {
    const file = byPath.get(path)
    if (!file) continue // não está mais alterado (ou nunca esteve): ignora
    if (file.blocked) return { ok: false, error: 'Um arquivo marcado parece ter senha ou é grande demais. Ele não pode ir no salvamento.' }
    chosen.push(file)
  }
  if (!chosen.length) return { ok: false, error: 'Nenhum arquivo marcado para salvar.' }
  const root = prepared.state.root
  const paths = chosen.flatMap((f) => (f.from ? [f.path, f.from] : [f.path]))
  const dir = await mkdtemp(join(tmpdir(), 'agent-code-git-'))
  try {
    const list = join(dir, 'paths')
    const msg = join(dir, 'message')
    await writeFile(list, paths.join('\0'), 'utf8')
    await writeFile(msg, `${text}\n`, 'utf8')
    const opts = { write: true, timeoutMs: COMMIT_TIMEOUT_MS, env: { GIT_LITERAL_PATHSPECS: '1' } }
    // `add -A` põe no índice o que é novo/apagado; `commit --only` grava SÓ estes
    // caminhos (o que já estava no índice por fora continua lá, sem entrar).
    await run(root, ['add', '-A', `--pathspec-from-file=${list}`, '--pathspec-file-nul'], opts)
    const github = await (deps.githubIdentity?.() ?? Promise.resolve(null)).catch(() => null)
    const ident = await identityArgs(root, run, deps.systemUser, github)
    await run(root, [...ident, 'commit', '--only', '-F', msg, `--pathspec-from-file=${list}`, '--pathspec-file-nul'], opts)
    const commit = (await run(root, ['rev-parse', '--short', 'HEAD']).catch(() => '')).trim()
    return { ok: true, commit: commit || undefined }
  } catch (error) {
    const detail = (error as { stderr?: string })?.stderr || (error instanceof Error ? error.message : '')
    console.error(`[git] salvar falhou: ${String(detail).split(/\r?\n/).slice(0, 3).join(' | ').slice(0, 300)}`)
    return { ok: false, error: 'Não deu para salvar. Peça ao agente para conferir o projeto.' }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
