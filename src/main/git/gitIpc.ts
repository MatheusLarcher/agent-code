import { isAbsolute } from 'node:path'
import { z } from 'zod'
import {
  GIT_MESSAGE_MAX_CHARS, GIT_SAVE_MAX_FILES, GitChannels, type GitCommitResult, type GitInstallResult, type GitPrepareSaveResult,
  type GitState
} from '../../shared/git'
import { claudeObserverEnv } from '../observerQuery'
import { TITLE_MODEL } from '../titles/conversationTitle'
import { loadGithubAuth } from '../github/githubAuthStore'
import { installGit } from './gitInstall'
import { suggestCommitMessage } from './gitMessage'
import { commitFiles, prepareSave } from './gitSave'
import { readGitState } from './gitState'
import { rememberGitState } from './gitStateCache'

/**
 * Fronteira IPC do git: zod em tudo que chega e nenhuma exceção atravessa o
 * IPC (a tela recebe estados e frases prontas). O index.ts só chama
 * registerGitIpc com o ipcMain dele.
 */

export type GitIpcListener = (event: unknown, ...args: unknown[]) => unknown

export interface GitIpcDeps {
  ipcMain: { handle(channel: string, listener: GitIpcListener): void }
  readState?: (cwd: string) => Promise<GitState>
  install?: () => Promise<GitInstallResult>
  prepare?: (cwd: string) => Promise<GitPrepareSaveResult>
  suggest?: (cwd: string, files: string[], convId?: string) => Promise<string | null>
  commit?: (cwd: string, files: string[], message: string) => Promise<GitCommitResult>
}

export const FolderPath = z
  .string()
  .min(1)
  .max(4096)
  .refine((p) => isAbsolute(p) && !p.includes('\0'), 'caminho inválido')

/** Caminho relativo à raiz do repositório, como o `status` devolve. */
const RepoPath = z.string().min(1).max(4096).refine((p) => !p.includes('\0') && !isAbsolute(p), 'caminho inválido')
const Files = z.array(RepoPath).min(1).max(GIT_SAVE_MAX_FILES)
const SuggestReq = z.strictObject({ cwd: FolderPath, files: Files, convId: z.string().max(200).optional() })
const CommitReq = z.strictObject({ cwd: FolderPath, files: Files, message: z.string().trim().min(1).max(GIT_MESSAGE_MAX_CHARS) })

const defaultSuggest = async (cwd: string, files: string[], convId?: string): Promise<string | null> =>
  suggestCommitMessage(cwd, files, { env: await claudeObserverEnv(convId, TITLE_MODEL) })

export function registerGitIpc(deps: GitIpcDeps): void {
  const readState = deps.readState ?? ((cwd: string) => readGitState(cwd))
  const install = deps.install ?? (() => installGit())
  deps.ipcMain.handle(GitChannels.state, async (_event, cwd): Promise<GitState> => {
    const parsed = FolderPath.safeParse(cwd)
    if (!parsed.success) return { kind: 'not-repo' }
    let state: GitState
    try {
      state = await readState(parsed.data)
    } catch {
      state = { kind: 'error', message: 'Não deu para ler o estado do git.' }
    }
    rememberGitState(parsed.data, state) // o celular lê os sinais daqui (nunca roda git)
    return state
  })
  deps.ipcMain.handle(GitChannels.install, async (): Promise<GitInstallResult> => {
    try {
      return await install()
    } catch {
      return { ok: false, message: 'Não deu para instalar o git.' }
    }
  })
  const prepare = deps.prepare ?? ((cwd: string) => prepareSave(cwd))
  deps.ipcMain.handle(GitChannels.prepareSave, async (_event, cwd): Promise<GitPrepareSaveResult> => {
    const parsed = FolderPath.safeParse(cwd)
    if (!parsed.success) return { ok: false, state: { kind: 'not-repo' }, error: 'Pasta inválida.' }
    try {
      return await prepare(parsed.data)
    } catch {
      return { ok: false, state: { kind: 'error', message: '' }, error: 'Não deu para ver o que mudou.' }
    }
  })
  const suggest = deps.suggest ?? defaultSuggest
  deps.ipcMain.handle(GitChannels.suggestMessage, async (_event, request): Promise<string | null> => {
    const parsed = SuggestReq.safeParse(request)
    if (!parsed.success) return null
    try {
      return await suggest(parsed.data.cwd, parsed.data.files, parsed.data.convId)
    } catch {
      return null
    }
  })
  const commit = deps.commit ?? ((cwd: string, files: string[], message: string) =>
    commitFiles(cwd, files, message, { githubIdentity: () => loadGithubAuth().then((a) => (a ? { login: a.login, id: a.id } : null)) }))
  deps.ipcMain.handle(GitChannels.commit, async (_event, request): Promise<GitCommitResult> => {
    const parsed = CommitReq.safeParse(request)
    if (!parsed.success) return { ok: false, error: 'Pedido de salvamento inválido.' }
    try {
      return await commit(parsed.data.cwd, parsed.data.files, parsed.data.message)
    } catch {
      return { ok: false, error: 'Não deu para salvar.' }
    }
  })
}
