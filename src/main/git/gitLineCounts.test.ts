// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GitSaveFile } from '../../shared/git'
import { parseNumstat, withLineCounts } from './gitLineCounts'

const file = (path: string, kind: GitSaveFile['kind']): GitSaveFile => ({ path, kind, blocked: null, large: false, sizeBytes: null }) as GitSaveFile

let dir = ''
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

describe('edições por arquivo na janela de salvar', () => {
  it('lê o numstat: nome com espaço, binário e renomeado', () => {
    const m = parseNumstat('3\t1\tsrc/a b.ts\0-\t-\tlogo.png\0' + '2\t0\t\0old.ts\0new.ts\0')
    expect(m.get('src/a b.ts')).toEqual({ added: 3, removed: 1, binary: false })
    expect(m.get('logo.png')?.binary).toBe(true)
    expect(m.get('new.ts')).toEqual({ added: 2, removed: 0, binary: false })
  })

  it('arquivo novo conta as linhas; rastreado vem do git; falha do git não derruba', async () => {
    dir = await mkdtemp(join(tmpdir(), 'linhas-'))
    await writeFile(join(dir, 'novo.py'), 'a\nb\nc')
    const run = async (): Promise<string> => '5\t2\tapp.py\0'
    const out = await withLineCounts(dir, [file('app.py', 'modified'), file('novo.py', 'untracked')], true, run)
    expect(out[0]).toMatchObject({ added: 5, removed: 2 })
    expect(out[1]).toMatchObject({ added: 3, removed: 0, binary: false })
    const falhou = await withLineCounts(dir, [file('app.py', 'modified')], true, async () => { throw new Error('x') })
    expect(falhou[0].added).toBeUndefined()
  })
})
