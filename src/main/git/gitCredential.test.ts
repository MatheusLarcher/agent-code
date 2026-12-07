import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runGit, type GitRunner } from '../po/poGit'
import { withGitCredential } from './gitCredential'
import { isGithubHttps, readOrigin } from './gitRemote'
const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map((p) => rm(p, { recursive: true, force: true }))) })
async function repo() {
  const dir = await mkdtemp(join(tmpdir(), 'credential-test-')); dirs.push(dir)
  await runGit(dir, ['init'], { write: true })
  await runGit(dir, ['remote', 'add', 'origin', 'https://github.com/owner/project.git'], { write: true })
  return dir
}
describe('credential isolation without network requests', () => {
  it('only exact safe HTTPS GitHub URLs receive credentials', async () => {
    for (const url of ['https://github.com:443/o/r', 'https://github.com:444/o/r', 'https://user@github.com/o/r', 'http://github.com/o/r', 'https://github.com.evil/o/r', 'https://github.com/o/r?x=y', 'git@github.com:o/r', 'https://other.com/o/r']) {
      expect(isGithubHttps(url)).toBe(false)
      await withGitCredential('', url, 'secret', async () => { throw new Error('must not inspect git') }, async (env) => { expect(env).toEqual({}) })
    }
    expect(isGithubHttps('https://github.com/owner/repo.git')).toBe(true)
  })
  it('sets auth only in env, resets helper/all headers, leaves config/remotes/argv clean', async () => {
    const cwd = await repo(), token = 'test_SECRET_123'
    await runGit(cwd, ['config', 'credential.helper', 'store'], { write: true })
    await runGit(cwd, ['config', 'http.https://github.com/owner/.extraHeader', 'Authorization: old'], { write: true })
    await runGit(cwd, ['config', 'credential.https://github.com.helper', 'store'], { write: true })
    await runGit(cwd, ['config', 'http.https://github.com/owner/.followRedirects', 'true'], { write: true })
    const calls: string[][] = []
    const run: GitRunner = async (root, args, opts) => { calls.push(args); return runGit(root, args, opts) }
    await withGitCredential(cwd, 'https://github.com/owner/project.git', token, run, async (env) => {
      expect(Number(env.GIT_CONFIG_COUNT)).toBeGreaterThanOrEqual(5)
      const entries = Array.from({ length: Number(env.GIT_CONFIG_COUNT) }, (_, i) => [env[`GIT_CONFIG_KEY_${i}`], env[`GIT_CONFIG_VALUE_${i}`]])
      expect(entries).toContainEqual(['credential.helper', ''])
      expect(entries).toContainEqual(['http.https://github.com/owner/.extraheader', ''])
      expect(entries).toContainEqual(['http.https://github.com/.extraHeader', `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`])
      expect(await run(cwd, ['config', '--get', 'http.https://github.com/.extraHeader'], { env })).toContain('Authorization: Basic')
      const effective = await run(cwd, ['config', '--get-urlmatch', 'http.extraheader', 'https://github.com/owner/project.git'], { env })
      expect(effective.trim().split(/\r?\n/).filter(Boolean)).toEqual([`Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`])
      expect((await run(cwd, ['config', '--get-urlmatch', 'http.followredirects', 'https://github.com/owner/project.git'], { env })).trim()).toBe('false')
      expect((await run(cwd, ['config', '--get-urlmatch', 'credential.helper', 'https://github.com/owner/project.git'], { env })).trim()).toBe('')
    })
    expect(JSON.stringify(calls)).not.toContain(token)
    expect(await readFile(join(cwd, '.git/config'), 'utf8')).not.toContain(token)
    expect(await run(cwd, ['config', '--list'])).not.toContain(token)
    expect(await run(cwd, ['remote', '-v'])).not.toContain(token)
  })
  it('old git fallback script has no token, executes via shell, and is cleaned even after failure', async () => {
    const cwd = await repo(), token = 'test_SECRET_123'; let script = ''
    const run: GitRunner = (root, args, opts) => args[0] === '--version' ? Promise.resolve('git version 2.30.0') : runGit(root, args, opts)
    await expect(withGitCredential(cwd, 'https://github.com/o/r', token, run, async (env) => {
      script = env.GIT_ASKPASS!
      expect(await readFile(script, 'utf8')).not.toContain(token)
      expect(env.GIT_CONFIG_PARAMETERS).not.toContain(token)
      expect((await runGit(cwd, ['config', '--get', 'credential.helper'], { env })).trim()).toBe('')
      expect((await runGit(cwd, ['config', '--get-urlmatch', 'http.followredirects', 'https://github.com/o/r'], { env })).trim()).toBe('false')
      if (process.platform !== 'win32') {
        const exec = promisify(execFile)
        expect((await exec(script, ['Username for github'], { env: { ...process.env, ...env } })).stdout.trim()).toBe('x-access-token')
        expect((await exec(script, ['Password for github'], { env: { ...process.env, ...env } })).stdout.trim()).toBe(token)
      }
      throw new Error('simulated network failure')
    })).rejects.toThrow('simulated')
    await expect(access(script)).rejects.toThrow()
  })
  it('rejects multi-push origins and malformed GitHub authorities', async () => {
    const cwd = await repo()
    await runGit(cwd, ['config', '--add', 'remote.origin.pushurl', 'https://github.com/o/r'], { write: true })
    await runGit(cwd, ['config', '--add', 'remote.origin.pushurl', 'https://other.com/o/r'], { write: true })
    expect(await readOrigin(cwd, runGit, true)).toMatchObject({ unsafe: true })
  })
})
