// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acharPastasDosProjetos } from './acharPastas'

describe('achar neste PC a pasta de projetos do outro PC', () => {
  it('casa pela identidade do projeto; só os pedidos; ignora oculta e pasta que falha', async () => {
    const raiz = await mkdtemp(join(tmpdir(), 'achar-'))
    for (const n of ['agent-code', 'projeto-a', '.oculta', 'quebrada', 'outro']) await mkdir(join(raiz, n))
    const ids: Record<string, string> = { 'agent-code': 'id-ac', 'projeto-a': 'id-pa', '.oculta': 'id-oc', outro: 'id-outro' }
    const identidade = async (pasta: string): Promise<{ projectId: string }> => {
      const nome = pasta.split(/[\\/]/).pop()!
      if (nome === 'quebrada') throw new Error('sem git')
      return { projectId: ids[nome] }
    }
    const achadas = await acharPastasDosProjetos(['id-ac', 'id-pa', 'id-oc', 'id-nao-existe'], [raiz, join(raiz, 'nao-existe')], identidade)
    expect(achadas).toEqual({ 'id-ac': join(raiz, 'agent-code'), 'id-pa': join(raiz, 'projeto-a') })
  })
})
