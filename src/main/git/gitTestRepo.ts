import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Repositórios temporários para os testes de git/* (sem config global do usuário). */

const IDENTITY = ['-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main']

export function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-C', dir, ...IDENTITY, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  })
}

export function tempDir(prefix = 'ac-git-'): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function write(dir: string, rel: string, content = 'x\n'): void {
  writeFileSync(join(dir, rel), content)
}

export function initRepo(): string {
  const dir = tempDir()
  git(dir, 'init', '-q')
  return dir
}

/** Repositório com um commit, ligado a um "GitHub" local (bare) e com upstream. */
export function repoWithRemote(): { dir: string; bare: string; cleanup: () => void } {
  const bare = tempDir('ac-git-bare-')
  git(bare, 'init', '-q', '--bare')
  const dir = initRepo()
  write(dir, 'a.txt', 'a\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'primeiro')
  git(dir, 'remote', 'add', 'origin', bare)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  return {
    dir,
    bare,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true })
      rmSync(bare, { recursive: true, force: true })
    }
  }
}
