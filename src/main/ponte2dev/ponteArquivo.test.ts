import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caminhoPonte2dev, configServidor2dev, lerPonte2dev, pidVivo } from './ponteArquivo'

const TOKEN = 'tok_ABCdef0123456789-_xyz'
const valido = { versao: 1, porta: 47321, token: TOKEN, pid: process.pid, iniciadoEm: '2026-12-02T10:00:00.000Z' }

let dir: string
let arquivo: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'ponte2dev-'))
  arquivo = path.join(dir, 'ponte.json')
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('caminhoPonte2dev', () => {
  it('usa ~/.2dev/ponte.json por padrão', () => {
    expect(caminhoPonte2dev({}, '/home/u')).toBe(path.join('/home/u', '.2dev', 'ponte.json'))
  })
  it('PONTE_2DEV_ARQUIVO troca o caminho inteiro', () => {
    expect(caminhoPonte2dev({ PONTE_2DEV_ARQUIVO: 'C:\\x\\p.json' }, '/home/u')).toBe('C:\\x\\p.json')
    expect(caminhoPonte2dev({ PONTE_2DEV_ARQUIVO: '   ' }, '/home/u')).toBe(path.join('/home/u', '.2dev', 'ponte.json'))
  })
})

describe('lerPonte2dev', () => {
  it('arquivo válido com pid vivo → porta, token e base', async () => {
    await writeFile(arquivo, JSON.stringify(valido))
    expect(await lerPonte2dev({ arquivo })).toEqual({ porta: 47321, token: TOKEN, base: 'http://127.0.0.1:47321/ponte' })
  })

  it('aceita BOM no começo', async () => {
    await writeFile(arquivo, `\uFEFF${JSON.stringify(valido)}`)
    expect(await lerPonte2dev({ arquivo })).not.toBeNull()
  })

  it('lê do PONTE_2DEV_ARQUIVO quando não recebe caminho', async () => {
    await writeFile(arquivo, JSON.stringify(valido))
    const antes = process.env['PONTE_2DEV_ARQUIVO']
    process.env['PONTE_2DEV_ARQUIVO'] = arquivo
    try {
      expect((await lerPonte2dev())?.porta).toBe(47321)
    } finally {
      if (antes === undefined) delete process.env['PONTE_2DEV_ARQUIVO']
      else process.env['PONTE_2DEV_ARQUIVO'] = antes
    }
  })

  it('arquivo ausente → null', async () => {
    expect(await lerPonte2dev({ arquivo })).toBeNull()
  })

  it('JSON inválido → null', async () => {
    await writeFile(arquivo, '{ versao: 1')
    expect(await lerPonte2dev({ arquivo })).toBeNull()
  })

  it.each([
    ['versao 2', { ...valido, versao: 2 }],
    ['sem token', { ...valido, token: undefined }],
    ['token curto', { ...valido, token: 'abc' }],
    ['token com quebra de linha', { ...valido, token: `${TOKEN}\r\nX-Evil: 1` }],
    ['porta fora da faixa', { ...valido, porta: 70000 }],
    ['porta texto', { ...valido, porta: '47321' }],
    ['pid zero', { ...valido, pid: 0 }],
    ['não é objeto', [1, 2]]
  ])('%s → null', async (_nome, conteudo) => {
    await writeFile(arquivo, JSON.stringify(conteudo))
    expect(await lerPonte2dev({ arquivo })).toBeNull()
  })

  it('pid morto → null', async () => {
    await writeFile(arquivo, JSON.stringify(valido))
    expect(await lerPonte2dev({ arquivo, pidVivo: () => false })).toBeNull()
  })

  it('arquivo grande demais → null', async () => {
    await writeFile(arquivo, JSON.stringify({ ...valido, iniciadoEm: 'x'.repeat(70_000) }))
    expect(await lerPonte2dev({ arquivo })).toBeNull()
  })
})

describe('pidVivo', () => {
  const erro = (code: string) => () => {
    throw Object.assign(new Error(code), { code })
  }
  it('sem erro → vivo; EPERM → vivo (de outro usuário); ESRCH → morto', () => {
    expect(pidVivo(1, () => {})).toBe(true)
    expect(pidVivo(1, erro('EPERM'))).toBe(true)
    expect(pidVivo(1, erro('ESRCH'))).toBe(false)
  })
  it('o próprio processo está vivo', () => {
    expect(pidVivo(process.pid)).toBe(true)
  })
})

describe('configServidor2dev', () => {
  it('servidor HTTP com o token e a conversa nos headers', () => {
    expect(configServidor2dev({ porta: 47321, token: TOKEN, base: 'http://127.0.0.1:47321/ponte' }, 'conv-1')).toEqual({
      type: 'http',
      url: 'http://127.0.0.1:47321/ponte',
      headers: { Authorization: `Bearer ${TOKEN}`, 'X-Conversa': 'conv-1' }
    })
  })
})
