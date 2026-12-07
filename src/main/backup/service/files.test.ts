import { mkdtemp, readdir, readFile, rm as realRm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// FUSE do Nuvra: rm/rename recém-fechado respondem EBUSY por um instante.
const busy = vi.hoisted(() => ({ rmAlways: false, renameTimes: 0 }))
const ebusy = (): Error => Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const rm: typeof actual.rm = async (...args) => {
    if (busy.rmAlways) throw ebusy()
    return actual.rm(...args)
  }
  const rename: typeof actual.rename = async (...args) => {
    if (busy.renameTimes > 0) {
      busy.renameTimes--
      throw ebusy()
    }
    return actual.rename(...args)
  }
  return { ...actual, rm, rename }
})

vi.mock('./busyRetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./busyRetry')>()
  return { retryBusy: <T>(op: () => Promise<T>) => actual.retryBusy(op, [1, 1, 1]) }
})

const { probeWritable, writeBackupFile } = await import('./files')

let dir = ''
afterEach(async () => {
  busy.rmAlways = false
  busy.renameTimes = 0
  if (dir) await realRm(dir, { recursive: true, force: true })
  dir = ''
})

describe('probeWritable', () => {
  it('pasta gravável: true e não deixa arquivo de teste (nem sobra antiga)', async () => {
    dir = await mkdtemp(join(tmpdir(), 'probe-'))
    await writeFile(join(dir, '.agentcode-teste-antigo'), '')
    expect(await probeWritable(dir, 1)).toBe(true)
    expect(await readdir(dir)).toEqual([])
  })

  it('apagar o teste dá "ocupado" (FUSE do Nuvra): a pasta continua acessível', async () => {
    dir = await mkdtemp(join(tmpdir(), 'probe-'))
    busy.rmAlways = true
    expect(await probeWritable(dir, 1)).toBe(true)
  })

  it('pasta que não existe: false', async () => {
    expect(await probeWritable(join(tmpdir(), 'nao-existe-xyz-123'), 1)).toBe(false)
  })
})

describe('writeBackupFile', () => {
  const noEncrypt = async (): Promise<void> => undefined

  it('rename por cima do backup do dia dá "ocupado" duas vezes: repete, substitui e não deixa .partial', async () => {
    dir = await mkdtemp(join(tmpdir(), 'write-'))
    const source = join(dir, 'origem.zip')
    await writeFile(source, 'novo')
    await writeFile(join(dir, 'b.zip'), 'antigo')
    busy.renameTimes = 2
    const size = await writeBackupFile({ source, dir, name: 'b.zip', key: null, encrypt: noEncrypt })
    expect(size).toBe(4)
    expect(await readFile(join(dir, 'b.zip'), 'utf8')).toBe('novo')
    expect((await readdir(dir)).sort()).toEqual(['b.zip', 'origem.zip'])
  })

  it('cifrado: a cifra roda fora da pasta escolhida e só o arquivo pronto chega nela', async () => {
    dir = await mkdtemp(join(tmpdir(), 'write-'))
    const local = await mkdtemp(join(tmpdir(), 'local-'))
    const source = join(local, 'origem.zip')
    await writeFile(source, 'claro')
    const targets: string[] = []
    const encrypt = async (src: string, target: string): Promise<void> => {
      targets.push(target)
      await writeFile(target, `cifra(${await readFile(src, 'utf8')})`)
    }
    try {
      await writeBackupFile({ source, dir, name: 'b.zip.acenc', key: {} as never, encrypt })
      expect(targets[0].startsWith(local)).toBe(true)
      expect(await readFile(join(dir, 'b.zip.acenc'), 'utf8')).toBe('cifra(claro)')
      expect(await readdir(dir)).toEqual(['b.zip.acenc'])
      expect(await readdir(local)).toEqual(['origem.zip'])
    } finally {
      await realRm(local, { recursive: true, force: true })
    }
  })
})
