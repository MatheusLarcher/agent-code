import { mkdtemp, readdir, rm as realRm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const rmMock = vi.hoisted(() => ({ fail: false }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const rm: typeof actual.rm = async (...args) => {
    if (rmMock.fail) throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
    return actual.rm(...args)
  }
  return { ...actual, rm }
})

const { probeWritable } = await import('./files')

describe('probeWritable', () => {
  let dir = ''
  afterEach(async () => {
    rmMock.fail = false
    if (dir) await realRm(dir, { recursive: true, force: true })
  })

  it('pasta gravável: true e não deixa arquivo de teste (nem sobra antiga)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'probe-'))
    await writeFile(join(dir, '.agentcode-teste-antigo'), '')
    expect(await probeWritable(dir, 1)).toBe(true)
    expect(await readdir(dir)).toEqual([])
  })

  it('apagar o teste dá "ocupado" (FUSE do Nuvra): a pasta continua acessível', async () => {
    dir = await mkdtemp(join(tmpdir(), 'probe-'))
    rmMock.fail = true
    expect(await probeWritable(dir, 1)).toBe(true)
  })

  it('pasta que não existe: false', async () => {
    expect(await probeWritable(join(tmpdir(), 'nao-existe-xyz-123'), 1)).toBe(false)
  })
})
