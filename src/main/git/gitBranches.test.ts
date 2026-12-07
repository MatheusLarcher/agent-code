import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runGit, type GitRunner } from '../po/poGit'
import { readFileDiff } from './gitBranchDiff'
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
    expect(result.branches[0]).toMatchObject({ count: 1, behind: 2, files: [{ path: 'b.txt', status: 'new', added: 1 }], fileCount: 1, added: 1, conflicts: [] })
    expect(result.quiet).toEqual(['copiada'])
  })

  it('diz o que mudou em cada arquivo e mostra o código', async () => {
    write(repo.dir, 'velho.txt', 'um\ndois\ntres\n')
    write(repo.dir, 'some.txt', 'tchau\n')
    git(repo.dir, 'add', '.')
    git(repo.dir, 'commit', '-q', '-m', 'base')
    git(repo.dir, 'push', '-q', 'origin', 'main')
    git(repo.dir, 'checkout', '-q', '-b', 'homol', 'main')
    git(repo.dir, 'mv', 'velho.txt', 'nome novo.txt')
    git(repo.dir, 'rm', '-q', 'some.txt')
    write(repo.dir, 'a.txt', 'outra\n')
    write(repo.dir, 'foto.bin', 'a\0b')
    git(repo.dir, 'add', '.')
    git(repo.dir, 'commit', '-q', '-m', 'mexe')
    git(repo.dir, 'push', '-q', 'origin', 'homol')
    git(repo.dir, 'checkout', '-q', 'main')

    const [branch] = (await listOtherBranches(repo.dir, run)).branches
    const byPath = Object.fromEntries(branch.files.map((f) => [f.path, f]))
    expect(byPath['a.txt'].status).toBe('changed')
    expect(byPath['some.txt'].status).toBe('removed')
    expect(byPath['nome novo.txt']).toMatchObject({ status: 'renamed', from: 'velho.txt' })
    expect(byPath['foto.bin']).toMatchObject({ status: 'new', binary: true })

    const diff = await readFileDiff(repo.dir, 'homol', 'a.txt', undefined, run)
    expect(diff.ok).toBe(true)
    expect(diff.hunks[0].lines.filter((l) => l.kind === 'add')).toEqual([{ kind: 'add', before: null, after: 1, text: 'outra' }])
    expect(diff.hunks[0].lines.some((l) => l.kind === 'del' && l.before === 1)).toBe(true)
    expect((await readFileDiff(repo.dir, 'homol', 'nome novo.txt', 'velho.txt', run)).hunks).toEqual([])
    expect((await readFileDiff(repo.dir, 'nao-existe', 'a.txt', undefined, run)).ok).toBe(false)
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
