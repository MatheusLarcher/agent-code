import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lembrarPastaDoProjeto, pastaInicialDoSeletor } from './ultimaPastaProjeto'

let raiz: string
let userData: string
const semRecentes = async (): Promise<string[]> => []

beforeEach(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'ultima-pasta-'))
  userData = join(raiz, 'dados')
  await mkdir(userData)
  await mkdir(join(raiz, 'GitHub', 'projeto'), { recursive: true })
})
afterEach(() => rm(raiz, { recursive: true, force: true }))

describe('pasta inicial do seletor de projeto', () => {
  it('abre na pasta que contém o último projeto, não dentro dele', async () => {
    await lembrarPastaDoProjeto(userData, join(raiz, 'GitHub', 'projeto'))
    expect(await pastaInicialDoSeletor(userData, semRecentes)).toBe(join(raiz, 'GitHub'))
  })

  it('pasta lembrada que sumiu: abre na primeira acima que existe', async () => {
    await lembrarPastaDoProjeto(userData, join(raiz, 'sumiu', 'fundo', 'projeto'))
    expect(await pastaInicialDoSeletor(userData, semRecentes)).toBe(raiz)
  })

  it('nada escolhido ainda: usa o projeto recente que existe neste PC', async () => {
    const recentes = async (): Promise<string[]> => [join(raiz, 'nao-existe', 'x'), join(raiz, 'GitHub', 'projeto')]
    expect(await pastaInicialDoSeletor(userData, recentes)).toBe(join(raiz, 'GitHub'))
  })

  it('arquivo estragado, sem recentes ou com falha: deixa o sistema escolher', async () => {
    await writeFile(join(userData, 'ultima-pasta-projeto.json'), '{quebrado')
    expect(await pastaInicialDoSeletor(userData, semRecentes)).toBeUndefined()
    expect(await pastaInicialDoSeletor(userData, async () => { throw new Error('banco') })).toBeUndefined()
  })
})
