import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { apkInfo } from './apkInfo'

describe('apkInfo', () => {
  it('devolve versão, nome e tamanho do APK', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'apkinfo-'))
    const f = join(dir, 'AgentCode-celular-0.1.240-release.apk')
    await writeFile(f, 'abc')
    expect(await apkInfo(f)).toEqual({ available: true, name: 'AgentCode-celular-0.1.240-release.apk', size: 3, version: '0.1.240' })
  })
  it('sem versão no nome, version é null; sem arquivo, indisponível', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'apkinfo-'))
    const f = join(dir, 'agent-remote.apk')
    await writeFile(f, 'x')
    expect((await apkInfo(f)).version).toBeNull()
    expect(await apkInfo(join(dir, 'nao-existe.apk'))).toEqual({ available: false, version: null })
  })
})
