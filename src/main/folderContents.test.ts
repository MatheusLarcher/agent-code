import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { folderContents } from './folderContents'

let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'pasta-')) })
afterEach(() => rm(dir, { recursive: true, force: true }))

describe('folderContents', () => {
  it('pasta só com arquivo do sistema conta como vazia', async () => {
    await writeFile(join(dir, '.directory'), '')
    expect(await folderContents(dir)).toEqual({ total: 0, nomes: [], projetos: [], totalProjetos: 0 })
  })

  it('acha os projetos git que estão dentro e limita os nomes', async () => {
    for (let i = 0; i < 10; i++) await mkdir(join(dir, `p${i}`, '.git'), { recursive: true })
    const r = await folderContents(dir)
    expect(r).toMatchObject({ total: 10, totalProjetos: 10 })
    expect(r.nomes).toHaveLength(8)
    expect(r.projetos).toHaveLength(8)
  })

  it('a própria pasta é um repositório: submódulo não conta como outro projeto', async () => {
    await mkdir(join(dir, '.git'))
    await mkdir(join(dir, 'sub', '.git'), { recursive: true })
    expect(await folderContents(dir)).toMatchObject({ total: 2, totalProjetos: 0 })
  })

  it('pasta ilegível: lança, para a tela avisar', async () => {
    await expect(folderContents(join(dir, 'nao-existe'))).rejects.toThrow()
  })
})
