import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitRepoOf } from './gitRepoOf'

let raiz: string
beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'repo-of-'))
})
afterEach(async () => {
  await rm(raiz, { recursive: true, force: true })
})

describe('gitRepoOf', () => {
  it('subpasta de repositório devolve o nome da raiz; a própria raiz também', async () => {
    await mkdir(join(raiz, '2D-Hub', '.git'), { recursive: true })
    await mkdir(join(raiz, '2D-Hub', 'video'), { recursive: true })
    expect(await gitRepoOf(join(raiz, '2D-Hub', 'video'))).toBe('2D-Hub')
    expect(await gitRepoOf(join(raiz, '2D-Hub'))).toBe('2D-Hub')
  })

  it('worktree (.git é arquivo) conta como repositório; pasta solta e vazio dão null', async () => {
    await mkdir(join(raiz, 'port'), { recursive: true })
    await writeFile(join(raiz, 'port', '.git'), 'gitdir: x')
    await mkdir(join(raiz, 'solta'), { recursive: true })
    expect(await gitRepoOf(join(raiz, 'port'))).toBe('port')
    expect(await gitRepoOf(join(raiz, 'solta'), async (p) => p.startsWith(join(raiz, 'port')))).toBeNull()
    expect(await gitRepoOf('  ')).toBeNull()
  })
})
