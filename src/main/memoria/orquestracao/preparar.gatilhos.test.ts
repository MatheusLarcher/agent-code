// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('vetores dos gatilhos em disco', () => {
  it('a 2ª abertura do app lê do disco e não recalcula; só o gatilho novo vai ao modelo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gatilhos-'))
    const embed = vi.fn(async (t: string[]) => t.map((x) => [x.length, 1]))
    const a = await import('./preparar')
    expect(await a.vetoresDeGatilhos(['oi', 'tudo bem'], embed, 'm', dir)).toEqual([[2, 1], [8, 1]])
    vi.resetModules() // simula abrir o app de novo: memória do processo vazia
    const b = await import('./preparar')
    const embed2 = vi.fn(async (t: string[]) => t.map((x) => [x.length, 2]))
    expect(await b.vetoresDeGatilhos(['oi', 'tudo bem', 'novo'], embed2, 'm', dir)).toEqual([[2, 1], [8, 1], [4, 2]])
    expect(embed2).toHaveBeenCalledWith(['novo'])
  })
})
