import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runGit, type GitRunner } from '../po/poGit'
import { bringBranch, listOtherBranches } from './gitBranches'
import { git, repoWithRemote, write } from './gitTestRepo'

describe('gitBranches', () => {
  let repo: ReturnType<typeof repoWithRemote>
  const idle = async (): Promise<boolean> => false
  const run: GitRunner = (cwd, args, opts) =>
    runGit(cwd, ['-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', ...args], opts)
  const publish = (name: string, file: string, content: string): void => {
    git(repo.dir, 'checkout', '-q', '-b', name, 'main')
    write(repo.dir, file, content)
    git(repo.dir, 'add', '.')
    git(repo.dir, 'commit', '-q', '-m', `de ${name}`)
    git(repo.dir, 'push', '-q', 'origin', name)
    git(repo.dir, 'checkout', '-q', 'main')
  }
  const commitHere = (file: string, content: string): void => {
    write(repo.dir, file, content)
    git(repo.dir, 'add', '.')
    git(repo.dir, 'commit', '-q', '-m', 'aqui')
  }
  beforeEach(() => { repo = repoWithRemote() })
  afterEach(() => repo.cleanup())

  it('lista o que falta e ignora commit já copiado', async () => {
    publish('homol', 'b.txt', 'b\n')
    publish('copiada', 'c.txt', 'c\n')
    commitHere('d.txt', 'd\n')
    git(repo.dir, 'cherry-pick', 'origin/copiada')
    const result = await listOtherBranches(repo.dir, run)
    expect(result.current).toBe('main')
    expect(result.branches.map((b) => b.name)).toEqual(['homol'])
    expect(result.branches[0]).toMatchObject({ count: 1, behind: 2, files: ['b.txt'], added: 1, conflicts: [] })
    expect(result.quiet).toEqual(['copiada'])
  })

  it('traz a branch sem conflito', async () => {
    publish('homol', 'b.txt', 'b\n')
    expect(await bringBranch(repo.dir, 'homol', idle, run)).toEqual({ ok: true })
    expect(readFileSync(join(repo.dir, 'b.txt'), 'utf8').trim()).toBe('b')
    expect((await listOtherBranches(repo.dir, run)).branches).toEqual([])
  })

  it('não mexe em nada com agente ocupado, arquivo alterado ou conflito', async () => {
    publish('homol', 'a.txt', 'deles\n')
    expect(await bringBranch(repo.dir, 'homol', async () => true, run)).toEqual({ ok: false, code: 'busy' })
    write(repo.dir, 'a.txt', 'meu\n')
    expect(await bringBranch(repo.dir, 'homol', idle, run)).toEqual({ ok: false, code: 'local-changes' })
    expect(readFileSync(join(repo.dir, 'a.txt'), 'utf8')).toBe('meu\n')
    commitHere('a.txt', 'meu\n')
    expect((await listOtherBranches(repo.dir, run)).branches[0].conflicts).toEqual(['a.txt'])
    expect(await bringBranch(repo.dir, 'homol', idle, run)).toEqual({ ok: false, code: 'conflict' })
    expect(await bringBranch(repo.dir, 'nao-existe', idle, run)).toEqual({ ok: false, code: 'gone' })
  })
})
