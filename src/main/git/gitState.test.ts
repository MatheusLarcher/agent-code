import { mkdirSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseStatusV2, readGitState, readRepo } from './gitState'
import { git, initRepo, repoWithRemote, tempDir, write } from './gitTestRepo'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})
const rm = (dir: string): void => void cleanups.push(() => rmSync(dir, { recursive: true, force: true }))

describe('parseStatusV2', () => {
  it('lê cabeçalhos, tipos de arquivo e caminhos com espaço', () => {
    const text = [
      '# branch.oid abc',
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +2 -3',
      '1 .M N... 100644 100644 100644 a a pasta/com espaço.txt',
      '1 A. N... 000000 100644 100644 0 a novo.ts',
      '1 D. N... 100644 000000 000000 a 0 velho.md',
      '2 R. N... 100644 100644 100644 a a R100 nome-novo.ts',
      'nome-antigo.ts',
      'u UU N... 100644 100644 100644 100644 a b c briga.txt',
      '? solto.txt',
      ''
    ].join('\0')
    const parsed = parseStatusV2(text)
    expect(parsed).toMatchObject({ oid: 'abc', head: 'main', upstream: 'origin/main', ahead: 2, behind: 3 })
    expect(parsed.files).toEqual([
      { path: 'pasta/com espaço.txt', kind: 'modified' },
      { path: 'novo.ts', kind: 'added' },
      { path: 'velho.md', kind: 'deleted' },
      { path: 'nome-novo.ts', kind: 'renamed', from: 'nome-antigo.ts' },
      { path: 'briga.txt', kind: 'conflict' },
      { path: 'solto.txt', kind: 'untracked' }
    ])
  })

  it('repositório novo e HEAD solto', () => {
    expect(parseStatusV2('# branch.oid (initial)\0# branch.head main\0')).toMatchObject({ oid: null, head: 'main' })
    expect(parseStatusV2('# branch.oid abc\0# branch.head (detached)\0')).toMatchObject({ head: null })
  })
})

describe('readGitState (repositórios de verdade)', () => {
  it('pasta que não é repositório', async () => {
    const dir = tempDir()
    rm(dir)
    expect(await readGitState(dir)).toEqual({ kind: 'not-repo' })
  })

  it('repositório sem commit e sem origin', async () => {
    const dir = initRepo()
    rm(dir)
    write(dir, 'a.txt')
    const state = await readGitState(dir)
    expect(state).toMatchObject({ kind: 'repo', hasCommits: false, hasOrigin: false, upstream: null, ahead: 0, behind: 0, changed: 1 })
  })

  it('branch sem upstream (origin existe, nunca enviou)', async () => {
    const dir = initRepo()
    rm(dir)
    write(dir, 'a.txt')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'um')
    git(dir, 'remote', 'add', 'origin', 'https://github.com/x/y.git')
    expect(await readGitState(dir)).toMatchObject({ kind: 'repo', hasCommits: true, hasOrigin: true, upstream: null, branch: 'main', changed: 0 })
  })

  it('HEAD solto', async () => {
    const dir = initRepo()
    rm(dir)
    write(dir, 'a.txt')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'um')
    git(dir, 'checkout', '-q', '--detach')
    expect(await readGitState(dir)).toMatchObject({ kind: 'repo', detached: true, branch: null })
  })

  it('arquivos alterados e commits à frente e atrás do "GitHub"', async () => {
    const { dir, bare, cleanup } = repoWithRemote()
    cleanups.push(cleanup)
    // Outra cópia envia 2 commits ao "GitHub"; esta faz 1 e altera 3 arquivos.
    const other = tempDir()
    rm(other)
    git(other, 'clone', '-q', bare, '.')
    write(other, 'b.txt')
    git(other, 'add', '.')
    git(other, 'commit', '-q', '-m', 'lá 1')
    write(other, 'c.txt')
    git(other, 'add', '.')
    git(other, 'commit', '-q', '-m', 'lá 2')
    git(other, 'push', '-q')
    git(dir, 'fetch', '-q')
    write(dir, 'd.txt')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'aqui')
    write(dir, 'a.txt', 'mudou\n')
    write(dir, 'e.txt')
    write(dir, 'f.txt')
    const state = await readGitState(dir)
    expect(state).toMatchObject({ kind: 'repo', hasOrigin: true, upstream: 'origin/main', ahead: 1, behind: 2, changed: 3 })
  })

  it('subpasta do repositório usa a raiz', async () => {
    const { dir, cleanup } = repoWithRemote()
    cleanups.push(cleanup)
    mkdirSync(join(dir, 'sub'))
    write(dir, 'sub/x.txt')
    const snap = await readRepo(join(dir, 'sub'))
    expect('state' in snap && snap.state.root).toBe(realpathSync(dir))
    expect('files' in snap && snap.files.map((f) => f.path)).toEqual(['sub/x.txt'])
  })

  it('git ausente vira estado próprio, sem lançar', async () => {
    const enoent = Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' })
    const run = async (): Promise<string> => {
      throw enoent
    }
    expect(await readGitState('/qualquer', run)).toEqual({ kind: 'missing-git' })
  })
})
