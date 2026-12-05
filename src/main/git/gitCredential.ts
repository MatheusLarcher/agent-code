import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GitRunner } from '../po/poGit'
import { isGithubHttps } from './gitRemote'

function cleanEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of Object.keys(process.env)) {
    if (/^(GIT_CONFIG_|GIT_TRACE|GIT_CURL_VERBOSE|GIT_ASKPASS|SSH_ASKPASS|AGENT_CODE_GIT_)/.test(key)) env[key] = undefined
  }
  env.GIT_TERMINAL_PROMPT = '0'
  env.GIT_TRACE = '0'
  env.GIT_TRACE_CURL = '0'
  env.GIT_CURL_VERBOSE = '0'
  return env
}

/** The token lives only in the network child's env; never log caught errors. */
export async function withGitCredential<T>(
  cwd: string, url: string, token: string | null, run: GitRunner,
  action: (env: NodeJS.ProcessEnv) => Promise<T>
): Promise<T> {
  if (!isGithubHttps(url) || !token) return action({})
  const env = cleanEnvironment()
  const version = (await run(cwd, ['--version'])).match(/(\d+)\.(\d+)/)
  const modern = version && (Number(version[1]) > 2 || (Number(version[1]) === 2 && Number(version[2]) >= 31))
  // Reset every inherited extraHeader scope, then add exactly one authorization.
  const keys = (await run(cwd, ['config', '--name-only', '--get-regexp', '^(http\\..*(extraheader|followredirects)|credential\\..*helper)$']).catch(() => '')).trim().split(/\r?\n/).filter(Boolean)
  const config: [string, string][] = [
    ['credential.helper', ''], ['http.extraHeader', ''],
    ...[...new Set(keys)].map((key): [string, string] => [key, /followredirects$/i.test(key) ? 'false' : '']),
    ['http.https://github.com/.extraHeader', ''], ['http.followRedirects', 'false'],
    ['http.https://github.com/.followRedirects', 'false']
  ]
  if (modern) {
    const authorization = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`
    // URL-match gives a more specific inherited scope precedence over the root.
    // Repeat only at the exact validated GitHub URL, resetting that scope first.
    config.push(['http.https://github.com/.extraHeader', authorization],
      [`http.${url}.extraHeader`, ''], [`http.${url}.extraHeader`, authorization])
    env.GIT_CONFIG_COUNT = String(config.length)
    config.forEach(([key, value], i) => { env[`GIT_CONFIG_KEY_${i}`] = key; env[`GIT_CONFIG_VALUE_${i}`] = value })
    return action(env)
  }
  // Older git: non-secret config may be argv, the secret is read only from env.
  // GIT_CONFIG_PARAMETERS is supported by old git; values are shell-quoted.
  const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`
  env.GIT_CONFIG_PARAMETERS = config.map(([key, value]) => quote(`${key}=${value}`)).join(' ')
  const dir = await mkdtemp(join(tmpdir(), 'agent-code-askpass-'))
  try {
    const script = join(dir, process.platform === 'win32' ? 'askpass.cmd' : 'askpass.sh')
    const content = process.platform === 'win32'
      ? '@echo off\r\necho %~1 | findstr /I "Username" >nul\r\nif not errorlevel 1 (echo x-access-token) else (echo %AGENT_CODE_GIT_TOKEN%)\r\n'
      : '#!/bin/sh\ncase "$1" in *Username*|*username*) printf "%s\\n" x-access-token ;; *) printf "%s\\n" "$AGENT_CODE_GIT_TOKEN" ;; esac\n'
    await writeFile(script, content, { mode: 0o700 })
    env.GIT_ASKPASS = script
    env.AGENT_CODE_GIT_TOKEN = token
    return await action(env)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
