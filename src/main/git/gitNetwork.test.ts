import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit, type GitRunner } from '../po/poGit'
import { createGitNetwork } from './gitNetwork'
import { isGitProjectBusy } from './gitProjectBusy'

const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map((p) => rm(p, { recursive: true, force: true }))) })
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'network-test-')); dirs.push(dir)
  const a = join(dir, 'a'), b = join(dir, 'b'), remote = join(dir, 'remote.git')
  const run: GitRunner = (cwd, args, opts) => runGit(cwd, args, { ...opts, env: { GIT_CONFIG_GLOBAL: join(dir, 'no-global'), GIT_CONFIG_NOSYSTEM: '1', ...opts?.env } })
  await run(dir, ['init', '--bare', '--initial-branch=main', remote], { write: true })
  await run(dir, ['clone', remote, a], { write: true })
  await writeFile(join(a, 'a.txt'), 'a1\n'); await writeFile(join(a, 'b.txt'), 'b1\n')
  const commit = async (cwd: string, message = 'change') => {
    await run(cwd, ['add', '.'], { write: true })
    await run(cwd, ['-c', 'user.name=test', '-c', 'user.email=test@test', 'commit', '-m', message], { write: true })
  }
  await commit(a, 'base'); await run(a, ['push', '-u', 'origin', 'main'], { write: true })
  await run(dir, ['clone', remote, b], { write: true })
  const auth = async () => ({ token: 'secret', login: 'octocat', id: 123 })
  const network = createGitNetwork({ run, auth, busy: async () => false })
  const update = async (file: string, text: string) => {
    await writeFile(join(a, file), text); await commit(a)
    await run(a, ['push', 'origin', 'main'], { write: true })
  }
  return { dir, a, b, remote, run, commit, network, update, auth }
}

describe('network against temporary bare origins only', () => {
  it('pull preserves different local file, refuses same file and divergence without changing HEAD/worktree', async () => {
    const f = await fixture()
    await writeFile(join(f.b, 'b.txt'), 'local\n')
    await f.update('a.txt', 'a2\n')
    expect((await f.network.pull(f.b)).ok).toBe(true)
    expect(await readFile(join(f.b, 'b.txt'), 'utf8')).toBe('local\n')
    expect(await readFile(join(f.b, 'a.txt'), 'utf8')).toBe('a2\n')
    await f.update('b.txt', 'remote\n')
    await writeFile(join(f.b, 'only-here.txt'), 'mine\n')
    const head = await f.run(f.b, ['rev-parse', 'HEAD'])
    const same = await f.network.pull(f.b)
    expect(same.code).toBe('local-changes'); expect(same.files).toEqual(['b.txt'])
    expect(await f.run(f.b, ['rev-parse', 'HEAD'])).toBe(head)
    expect(await readFile(join(f.b, 'b.txt'), 'utf8')).toBe('local\n')
    await f.commit(f.b)
    const before = await f.run(f.b, ['rev-parse', 'HEAD'])
    const diverged = await f.network.pull(f.b)
    expect(diverged).toMatchObject({ code: 'diverged', ahead: 1, behind: 1 })
    expect(await f.run(f.b, ['rev-parse', 'HEAD'])).toBe(before)
    expect(await readFile(join(f.b, 'b.txt'), 'utf8')).toBe('local\n')
  })
  it('save+push pulls first, commits only selected files with noreply identity, preserves commit on push failure', async () => {
    const f = await fixture()
    await f.update('a.txt', 'a2\n')
    await writeFile(join(f.b, 'b.txt'), 'chosen\n')
    await writeFile(join(f.b, 'other.txt'), 'not chosen\n')
    const calls: string[][] = []
    const run: GitRunner = async (cwd, args, opts) => {
      calls.push(args)
      if (args[0] === 'push') throw new Error('secret raw failure')
      return f.run(cwd, args, opts)
    }
    const net = createGitNetwork({ run, auth: f.auth, busy: async () => false })
    const result = await net.saveAndPush({ cwd: f.b, files: ['b.txt'], message: 'selected\n\nCo-Authored-By: nobody' })
    expect(result).toMatchObject({ ok: false, committed: true, code: 'push-failed', ahead: 1, behind: 0 })
    expect(result.commit).toBeTruthy(); expect(JSON.stringify(result)).not.toContain('secret raw')
    expect(await f.run(f.b, ['log', '-1', '--format=%ae'])).toBe('123+octocat@users.noreply.github.com\n')
    expect(await f.run(f.b, ['log', '-1', '--format=%B'])).not.toContain('Co-Authored-By')
    expect(await f.run(f.b, ['show', '--format=', '--name-only', 'HEAD'])).toBe('b.txt\n')
    expect(calls.findIndex((a) => a[0] === 'fetch')).toBeLessThan(calls.findIndex((a) => a[0] === 'merge'))
    expect(calls.findIndex((a) => a[0] === 'merge')).toBeLessThan(calls.findIndex((a) => a.includes('commit')))
    expect(await readFile(join(f.b, 'a.txt'), 'utf8')).toBe('a2\n')
    expect(await readFile(join(f.b, 'other.txt'), 'utf8')).toBe('not chosen\n')
  })
  it('save+push success leaves no pending signals; push behind origin is refused with push-rejected', async () => {
    const f = await fixture()
    await writeFile(join(f.b, 'b.txt'), 'mine\n')
    const sent = await f.network.saveAndPush({ cwd: f.b, files: ['b.txt'], message: 'mine' })
    expect(sent).toMatchObject({ ok: true, committed: true, ahead: 0, behind: 0 })
    expect(sent.state).toMatchObject({ ahead: 0, behind: 0, changed: 0 })
    expect(await f.run(f.remote, ['log', '-1', '--format=%s', 'main'])).toBe('mine\n')
    // Outra cópia envia antes: o envio daqui é recusado sem forçar nada.
    await f.run(f.a, ['pull', '--ff-only'], { write: true })
    await f.update('a.txt', 'theirs\n')
    await writeFile(join(f.b, 'c.txt'), 'local\n'); await f.commit(f.b, 'local')
    const head = await f.run(f.b, ['rev-parse', 'HEAD'])
    const pushed = await f.network.push(f.b)
    expect(pushed).toMatchObject({ ok: false, code: 'push-rejected', ahead: 1, behind: 1 })
    expect(await f.run(f.b, ['rev-parse', 'HEAD'])).toBe(head)
    expect(await f.run(f.remote, ['log', '-1', '--format=%s', 'main'])).toBe('change\n')
  })
  it('first push uses only current branch even with configured push refspecs', async () => {
    const f = await fixture()
    await f.run(f.b, ['checkout', '-b', 'new-branch'], { write: true })
    await f.run(f.b, ['config', 'remote.origin.push', 'refs/heads/main:refs/heads/unwanted'], { write: true })
    expect(await f.network.info(f.b)).toMatchObject({ canPush: true, needsUpstream: true })
    expect((await f.network.push(f.b)).ok).toBe(true)
    expect((await f.run(f.b, ['rev-parse', '--abbrev-ref', '@{u}'])).trim()).toBe('origin/new-branch')
    expect(await f.run(f.remote, ['branch', '--list', 'unwanted'])).toBe('')
  })
  it('rechecks busy after fetch in pull and automatic pull; no merge/commit is attempted', async () => {
    const f = await fixture(); await f.update('a.txt', 'remote\n')
    let busy = false
    const calls: string[][] = []
    const run: GitRunner = async (cwd, args, opts) => {
      calls.push(args); const result = await f.run(cwd, args, opts)
      if (args[0] === 'fetch') busy = true
      return result
    }
    const net = createGitNetwork({ run, auth: f.auth, busy: async () => busy })
    expect((await net.pull(f.b)).code).toBe('busy')
    expect(calls.some((a) => a[0] === 'merge')).toBe(false)
    busy = false
    expect((await net.saveAndPush({ cwd: f.b, files: ['b.txt'], message: 'x' })).code).toBe('busy')
    expect(calls.some((a) => a.includes('commit'))).toBe(false)
  })
  it('rejects other upstream and detached head safely', async () => {
    const f = await fixture()
    await f.run(f.b, ['config', 'branch.main.remote', 'elsewhere'], { write: true })
    expect((await f.network.pull(f.b)).code).toBe('unsafe-upstream')
    await f.run(f.b, ['checkout', '--detach'], { write: true })
    expect((await f.network.pull(f.b)).code).toBe('unsafe-upstream')
  })
  it('passes token only to child env for effective GitHub destination, never argv/config or external rewritten URL', async () => {
    const f = await fixture()
    await f.run(f.b, ['remote', 'set-url', 'origin', 'https://github.com/owner/repo.git'], { write: true })
    const calls: { args: string[]; env?: NodeJS.ProcessEnv }[] = []
    const run: GitRunner = async (cwd, args, opts) => {
      if (args[0] === 'fetch' || args[0] === 'push') { calls.push({ args, env: opts?.env }); return '' }
      return f.run(cwd, args, opts)
    }
    const net = createGitNetwork({ run, auth: f.auth, busy: async () => false })
    expect((await net.push(f.b)).ok).toBe(true)
    const encoded = Buffer.from('x-access-token:secret').toString('base64')
    for (const call of calls) {
      expect(JSON.stringify(call.args)).not.toContain('secret')
      expect(JSON.stringify(call.args)).not.toContain(encoded)
      expect(Object.values(call.env ?? {}).some((value) => value?.includes(encoded))).toBe(true)
    }
    expect(calls.find((c) => c.args[0] === 'push')?.args).toEqual(['push', 'origin', 'HEAD:refs/heads/main'])
    expect(await readFile(join(f.b, '.git/config'), 'utf8')).not.toContain(encoded)
    await f.run(f.b, ['config', 'url.https://external.invalid/.insteadOf', 'https://github.com/'], { write: true })
    calls.length = 0
    expect((await net.fetch(f.b)).ok).toBe(true)
    expect(calls[0].env).toEqual({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' })
  })
  it('busy guard covers canonical roots, nested paths, aliases and background work', async () => {
    const f = await fixture(); const nested = join(f.b, 'nested'); await mkdir(nested)
    const alias = join(f.dir, 'alias'); await symlink(f.b, alias, 'dir')
    const session = { liveOptions: () => ({ cwd: join(alias, 'nested') }), isTurnActive: () => false, hasBackgroundWork: () => true }
    expect(await isGitProjectBusy(f.b, [session])).toBe(true)
    expect(await isGitProjectBusy(f.a, [session])).toBe(false)
  })
})
