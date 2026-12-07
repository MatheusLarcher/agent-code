import { realpath } from 'node:fs/promises'
import type { GitNetworkCode, GitNetworkInfo, GitNetworkResult, GitSaveAndPushRequest } from '../../shared/gitNetwork'
import type { GitRepoState } from '../../shared/git'
import { runGit, type GitRunner } from '../po/poGit'
import { withGitCredential } from './gitCredential'
import { readOrigin, safeUpstream } from './gitRemote'
import { commitFiles, type CommitDeps } from './gitSave'
import { readRepo, type RepoSnapshot } from './gitState'

export interface NetworkAuth { token: string; login: string; id: number }
export interface GitNetworkDeps {
  run?: GitRunner
  auth: () => Promise<NetworkAuth | null>
  busy: (root: string) => Promise<boolean>
  commit?: typeof commitFiles
  commitDeps?: CommitDeps
}
const messages: Record<GitNetworkCode, string> = {
  'invalid-input': 'Pedido inválido.', 'not-repo': 'Esta pasta não é um projeto com git.',
  'no-origin': 'Este projeto ainda não tem um destino (origin). Peça ao agente para configurar.',
  'no-branch': 'Escolha uma branch com salvamentos antes de enviar.',
  'connect-github': 'Conecte sua conta do GitHub para continuar.',
  'unsafe-remote': 'O endereço deste projeto precisa ser conferido pelo agente antes de continuar.',
  'unsafe-upstream': 'O destino desta branch é diferente do origin. Peça ao agente para conferir.',
  busy: 'O agente ainda está trabalhando neste projeto. Espere terminar para baixar.',
  diverged: 'Há salvamentos aqui e atualizações lá que precisam ser juntados. Peça ao agente para resolver sem perder nada.',
  'local-changes': 'Não foi possível baixar sem alterar seus arquivos locais. Peça ao agente para juntar sem perder nada.',
  'fetch-failed': 'Não deu para checar atualizações. Confira a conexão e tente novamente; se usa outro tipo de acesso, peça ao agente para conferir.',
  'push-rejected': 'Há atualizações no GitHub. Baixe (pull) antes de enviar.',
  'push-failed': 'Não deu para enviar. Seus salvamentos continuam aqui. Confira a conexão ou peça ao agente para conferir o acesso.',
  'commit-failed': 'Não deu para salvar os arquivos marcados. Peça ao agente para conferir o projeto.',
  'operation-failed': 'Não deu para realizar esta operação. Peça ao agente para conferir o projeto.'
}
/** Usa o login salvo do git da máquina sem abrir janela nem pedir senha. */
const MACHINE_NO_PROMPT: NodeJS.ProcessEnv = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }
const AUTH_FAILED = /authentication failed|could not read username|terminal prompts disabled|invalid username or password|403|permission to .* denied|repository not found/i

export function networkFailure(code: GitNetworkCode, snap?: RepoSnapshot): GitNetworkResult {
  return { ok: false, code, message: messages[code], ...(snap ? details(snap) : {}) }
}
function details(snap: RepoSnapshot): Pick<GitNetworkResult, 'state' | 'files' | 'ahead' | 'behind'> {
  return { state: snap.state, files: snap.files.map((f) => f.path), ahead: snap.state.ahead, behind: snap.state.behind }
}

export function createGitNetwork(deps: GitNetworkDeps) {
  const run = deps.run ?? runGit
  const locks = new Map<string, Promise<unknown>>()
  /** Pastas em que o GitHub recusou o login do git da máquina. */
  const machineDenied = new Set<string>()
  const snapshot = async (cwd: string): Promise<RepoSnapshot | null> => {
    const snap = await readRepo(cwd, run)
    return 'state' in snap ? snap : null
  }
  async function locked(cwd: string, action: (snap: RepoSnapshot) => Promise<GitNetworkResult>): Promise<GitNetworkResult> {
    const snap = await snapshot(cwd)
    if (!snap) return networkFailure('not-repo')
    const key = await realpath(snap.state.root)
    const previous = locks.get(key) ?? Promise.resolve()
    const job = previous.catch(() => undefined).then(async () => {
      const fresh = await snapshot(key)
      if (!fresh) return networkFailure('not-repo')
      return action(fresh)
    }).catch(() => networkFailure('operation-failed'))
    locks.set(key, job)
    try { return await job } finally { if (locks.get(key) === job) locks.delete(key) }
  }
  async function info(cwd: string): Promise<GitNetworkInfo> {
    const snap = await snapshot(cwd)
    const origin = snap ? await readOrigin(snap.state.root, run, true) : null
    // Sem a conta do app, vale o login que o git da máquina já tem; só pede
    // "Conectar GitHub" depois que o GitHub recusou esse acesso.
    const connected = !!await deps.auth() || !(snap && machineDenied.has(snap.state.root))
    return {
      github: origin?.github ?? false, connected, hasOrigin: !!origin,
      canPush: !!(snap?.state.branch && snap.state.hasCommits && origin && !origin.unsafe && (!origin.github || connected)),
      needsUpstream: !!snap && !snap.state.upstream
    }
  }
  async function network(snap: RepoSnapshot, push = false): Promise<GitNetworkResult | null> {
    const { root, branch, hasCommits, upstream } = snap.state
    const origin = await readOrigin(root, run, push)
    if (!origin) return networkFailure('no-origin', snap)
    if (origin.unsafe) return networkFailure('unsafe-remote', snap)
    if (push && (!branch || !hasCommits)) return networkFailure('no-branch', snap)
    if (upstream && (!branch || !await safeUpstream(root, branch, run))) return networkFailure('unsafe-upstream', snap)
    const auth = origin.github ? await deps.auth() : null
    try {
      const args = push
        ? ['push', ...(upstream ? [] : ['--set-upstream']), 'origin', `HEAD:refs/heads/${branch}`]
        : ['fetch', '--no-recurse-submodules', 'origin']
      await withGitCredential(root, origin.url, auth?.token ?? null, run, (env) =>
        run(root, args, { env: auth ? env : { ...env, ...MACHINE_NO_PROMPT }, write: true, timeoutMs: 120_000 }))
      machineDenied.delete(root)
      return null
    } catch (error) {
      // Inspect only for categorization; never return/log child output or errors.
      const stderr = (error as { stderr?: unknown })?.stderr
      if (origin.github && !auth && typeof stderr === 'string' && AUTH_FAILED.test(stderr)) {
        machineDenied.add(root)
        return networkFailure('connect-github', snap)
      }
      const rejected = typeof stderr === 'string' && /non-fast-forward|fetch first|\[rejected\]/i.test(stderr)
      const fresh = await snapshot(root) ?? snap
      return networkFailure(push ? (rejected || fresh.state.behind > 0 ? 'push-rejected' : 'push-failed') : 'fetch-failed', fresh)
    }
  }
  async function merge(snap: RepoSnapshot): Promise<GitNetworkResult> {
    const { root, branch, upstream } = snap.state
    if (await deps.busy(root)) return networkFailure('busy', snap)
    if (!upstream || !branch || !await safeUpstream(root, branch, run)) return networkFailure('unsafe-upstream', snap)
    if (snap.state.ahead && snap.state.behind) return networkFailure('diverged', snap)
    // Recheck immediately before the only worktree-changing command.
    if (await deps.busy(root)) return networkFailure('busy', snap)
    try {
      await run(root, ['merge', '--ff-only', '@{u}'], { write: true, timeoutMs: 120_000 })
      return { ok: true, ...details(await snapshot(root) ?? snap) }
    } catch {
      const fresh = await snapshot(root) ?? snap
      const failure = networkFailure('local-changes', fresh)
      // Só os arquivos que mudaram aqui E no remoto; sem interseção, mantém todos.
      const incoming = await run(root, ['diff', '--name-only', '-z', 'HEAD', '@{u}']).then((out) => new Set(out.split('\0').filter(Boolean))).catch(() => null)
      const both = incoming ? (failure.files ?? []).filter((path) => incoming.has(path)) : []
      return both.length ? { ...failure, files: both } : failure
    }
  }
  async function fetch(cwd: string): Promise<GitNetworkResult> {
    return locked(cwd, async (snap) => {
      const failure = await network(snap)
      return failure ?? { ok: true, ...details(await snapshot(snap.state.root) ?? snap) }
    })
  }
  async function pull(cwd: string): Promise<GitNetworkResult> {
    return locked(cwd, async (snap) => {
      if (await deps.busy(snap.state.root)) return networkFailure('busy', snap)
      const failure = await network(snap)
      if (failure) return failure
      return merge(await snapshot(snap.state.root) ?? snap)
    })
  }
  async function push(cwd: string): Promise<GitNetworkResult> {
    return locked(cwd, async (snap) => {
      const failure = await network(snap)
      if (failure) return failure
      const fresh = await snapshot(snap.state.root) ?? snap
      if (fresh.state.behind) return networkFailure('push-rejected', fresh)
      return await network(fresh, true) ?? { ok: true, ...details(await snapshot(snap.state.root) ?? fresh) }
    })
  }
  async function saveAndPush(request: GitSaveAndPushRequest): Promise<GitNetworkResult> {
    return locked(request.cwd, async (snap) => {
      const failedFetch = await network(snap)
      if (failedFetch) return failedFetch
      let fresh = await snapshot(snap.state.root) ?? snap
      if (fresh.state.behind) {
        if (fresh.state.ahead) return networkFailure('diverged', fresh)
        const pulled = await merge(fresh)
        if (!pulled.ok) return pulled
        fresh = await snapshot(snap.state.root) ?? fresh
      }
      const committed = await (deps.commit ?? commitFiles)(fresh.state.root, request.files, request.message, {
        ...deps.commitDeps, run,
        githubIdentity: async () => { const auth = await deps.auth(); return auth ? { login: auth.login, id: auth.id } : null }
      })
      if (!committed.ok) return networkFailure('commit-failed', fresh)
      fresh = await snapshot(snap.state.root) ?? fresh
      const result = await network(fresh, true) ?? { ok: true, ...details(await snapshot(snap.state.root) ?? fresh) }
      return { ...result, commit: committed.commit, committed: true,
        ...(!result.ok ? { message: `O salvamento ficou neste computador. ${result.message}` } : {}) }
    })
  }
  return { info, fetch, pull, push, saveAndPush }
}
export type GitNetwork = ReturnType<typeof createGitNetwork>
