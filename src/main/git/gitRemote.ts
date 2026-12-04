import type { GitRunner } from '../po/poGit'

/** Deliberadamente estrito: sem usuário, senha, porta, escapes ou outro host. */
export function isGithubHttps(url: string): boolean {
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(url)
}
export interface GitRemote { url: string; github: boolean; unsafe: boolean }
export async function readOrigin(cwd: string, run: GitRunner, push = false): Promise<GitRemote | null> {
  const args = ['remote', 'get-url', ...(push ? ['--push'] : []), '--all', 'origin']
  const urls = (await run(cwd, args).catch(() => '')).trim().split(/\r?\n/).filter(Boolean)
  if (!urls.length) return null
  // Git can push to several URLs. Never send a token (or commits) to that setup.
  const url = urls[0]
  const github = isGithubHttps(url)
  const mentionsGithub = /github\.com/i.test(url) && /^https?:/i.test(url)
  return { url, github, unsafe: urls.length !== 1 || (mentionsGithub && !github) }
}

export async function safeUpstream(cwd: string, branch: string, run: GitRunner): Promise<boolean> {
  const get = (key: string): Promise<string> => run(cwd, ['config', '--get', key]).then((v) => v.trim()).catch(() => '')
  const [remote, merge] = await Promise.all([get(`branch.${branch}.remote`), get(`branch.${branch}.merge`)])
  return remote === 'origin' && merge === `refs/heads/${branch}`
}
