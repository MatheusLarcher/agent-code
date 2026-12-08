// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { readWorkingDiff } from './gitWorkingDiff'

let dir = ''
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir })

describe('edições de arquivo ainda não salvo', () => {
  it('rastreado mostra o diff contra o último commit; novo vem inteiro como linhas a mais; fora do projeto é recusado', async () => {
    dir = await mkdtemp(join(tmpdir(), 'wdiff-'))
    git('init', '-q')
    await writeFile(join(dir, 'a.txt'), 'um\ndois\n')
    git('add', '.')
    git('commit', '-qm', 'x')
    await writeFile(join(dir, 'a.txt'), 'um\nDOIS\n')
    await writeFile(join(dir, 'novo.py'), 'print(1)\nprint(2)\n')

    const changed = await readWorkingDiff(dir, 'a.txt')
    const kinds = changed.hunks.flatMap((h) => h.lines.map((l) => `${l.kind}:${l.text}`))
    expect(kinds).toEqual(['same:um', 'del:dois', 'add:DOIS'])

    const added = await readWorkingDiff(dir, 'novo.py')
    expect(added.hunks[0].lines.map((l) => l.text)).toEqual(['print(1)', 'print(2)'])

    expect((await readWorkingDiff(dir, '../fora.txt')).ok).toBe(false)
  })
})
