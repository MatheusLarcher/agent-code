// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acharPastasDosProjetos } from './acharPastas'
import { identityFromGit } from './projectIdentity'

const git: Record<string, { remoteGit: string; rootCommit: string }> = {
  'agent-code': { remoteGit: 'github.com/u/agent-code', rootCommit: 'r-ac' },
  'projeto-a': { remoteGit: 'github.com/u/projeto-a', rootCommit: 'r-pa' },
  '.oculta': { remoteGit: 'github.com/u/oculta', rootCommit: 'r-oc' },
  // renomeado: o endereço mudou, o primeiro commit é o mesmo de antes
  'novo-nome': { remoteGit: 'github.com/u/novo-nome', rootCommit: 'r-renomeado' },
  'sem-commit': { remoteGit: '', rootCommit: '' }
}
const id = (remote: string, root: string, nome: string): string => identityFromGit(remote, root, nome).projectId

async function montar(): Promise<{ raiz: string; lerGit: (p: string) => Promise<{ localPath: string; remoteGit: string; rootCommit: string }> }> {
  const raiz = await mkdtemp(join(tmpdir(), 'achar-'))
  for (const n of [...Object.keys(git), 'quebrada']) await mkdir(join(raiz, n))
  const lerGit = async (pasta: string) => {
    const nome = pasta.split(/[\\/]/).pop()!
    if (!git[nome]) throw new Error('sem git')
    return { localPath: pasta, ...git[nome] }
  }
  return { raiz, lerGit }
}

describe('achar neste PC a pasta de projetos do outro PC', () => {
  it('casa pela identidade do projeto; só os pedidos; ignora oculta e pasta que falha', async () => {
    const { raiz, lerGit } = await montar()
    const idAc = id('github.com/u/agent-code', 'r-ac', 'x')
    const idPa = id('github.com/u/projeto-a', 'r-pa', 'x')
    const idOc = id('github.com/u/oculta', 'r-oc', 'x')
    const achadas = await acharPastasDosProjetos([idAc, idPa, idOc, 'id-nao-existe'], [raiz, join(raiz, 'nao-existe')], lerGit)
    expect(achadas).toEqual({ [idAc]: join(raiz, 'agent-code'), [idPa]: join(raiz, 'projeto-a') })
  })

  it('acha o repositório renomeado pelo endereço antigo + primeiro commit', async () => {
    const { raiz, lerGit } = await montar()
    const antigo = id('github.com/u/nome-antigo', 'r-renomeado', 'x')
    const achadas = await acharPastasDosProjetos([{ id: antigo, remoteGit: 'github.com/u/nome-antigo' }], [raiz], lerGit)
    expect(achadas).toEqual({ [antigo]: join(raiz, 'novo-nome') })
  })

  it('endereço antigo sem o mesmo primeiro commit não casa (outro projeto)', async () => {
    const { raiz, lerGit } = await montar()
    const outro = id('github.com/u/nome-antigo', 'r-outro', 'x')
    const semRaiz = id('github.com/u/nome-antigo', '', 'x')
    const achadas = await acharPastasDosProjetos(
      [{ id: outro, remoteGit: 'github.com/u/nome-antigo' }, { id: semRaiz, remoteGit: 'github.com/u/nome-antigo' }],
      [raiz], lerGit)
    expect(achadas).toEqual({})
  })
})

describe('pasta gravada por outra instalação no mesmo PC (Homol × Agent Code)', () => {
  it('a pasta gravada fora das raízes de costume vale quando a identidade confere', async () => {
    const { raiz, lerGit } = await montar()
    const idAc = id('github.com/u/agent-code', 'r-ac', 'x')
    const fora = join(raiz, 'agent-code')
    const achadas = await acharPastasDosProjetos([{ id: idAc, pastaGravada: fora }], [], lerGit)
    expect(achadas).toEqual({ [idAc]: fora })
  })

  it('pasta gravada de OUTRO projeto não casa', async () => {
    const { raiz, lerGit } = await montar()
    const idAc = id('github.com/u/agent-code', 'r-ac', 'x')
    const achadas = await acharPastasDosProjetos([{ id: idAc, pastaGravada: join(raiz, 'projeto-a') }], [], lerGit)
    expect(achadas).toEqual({})
  })
})
