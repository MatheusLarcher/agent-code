// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  abrirV10, cifrarV10, gravarModoSegredos, lerModoSegredos, lugarArquivo, migrarSegredos, type CifraSistema, type LugarSegredo
} from './linuxSegredos'

const pastas: string[] = []
function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'segredos-'))
  pastas.push(p)
  return p
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

/** "Chaveiro" de teste: v11 = prefixo + texto invertido (o formato não importa, só que abre e fecha). */
const chaveiro: CifraSistema = {
  abrir: (d) => {
    const p = d.subarray(0, 3).toString('latin1')
    if (p === 'v10') return abrirV10(d)
    if (p !== 'v11') throw new Error('formato desconhecido')
    const t = d.subarray(3).toString('utf8')
    if (t.startsWith('!')) throw new Error('chave antiga')
    return [...t].reverse().join('')
  },
  fechar: (t) => Buffer.concat([Buffer.from('v11'), Buffer.from([...t].reverse().join(''), 'utf8')])
}
const v11 = (t: string): string => chaveiro.fechar(t).toString('base64')
const v10 = (t: string): string => cifrarV10(t).toString('base64')

function memoria(nome: string, valor: string | null, campos: string[][]): LugarSegredo & { valor: string | null } {
  const l = {
    nome,
    campos,
    valor,
    ler: async () => l.valor,
    gravar: async (v: string) => void (l.valor = v)
  }
  return l
}

describe('modo serviço Linux: formato v10 do Chromium', () => {
  it('bate com o que o Electron 42 de Linux gravou em basic (prova feita no WSL)', () => {
    const doElectron = 'djEwNJp2bt/htiJj1FsOwaZ39w=='
    expect(abrirV10(Buffer.from(doElectron, 'base64'))).toBe('segredo-ção')
    expect(cifrarV10('segredo-ção').toString('base64')).toBe(doElectron)
  })

  it('modo guardado: padrão é o chaveiro; basic e voltar sobrevivem; chaveiro apaga o arquivo', () => {
    const p = pasta()
    expect(lerModoSegredos(p)).toBe('chaveiro')
    gravarModoSegredos(p, 'basic')
    expect(lerModoSegredos(p)).toBe('basic')
    gravarModoSegredos(p, 'voltar')
    expect(lerModoSegredos(p)).toBe('voltar')
    gravarModoSegredos(p, 'chaveiro')
    expect(existsSync(join(p, 'segredos-linux.json'))).toBe(false)
  })
})

describe('modo serviço Linux: ida e volta dos logins', () => {
  it('ida: cada v11 vira v10 com o mesmo texto; o resto do arquivo fica; a cópia some no fim', async () => {
    const p = pasta()
    const bootstrap = join(p, 'storage-bootstrap.json')
    writeFileSync(bootstrap, JSON.stringify({ version: 2, local: { port: 5, encryptedPassword: v11('senha-pg') }, postgres: { encryptedPassword: '' } }))
    const frase = join(p, 'frase.local')
    writeFileSync(frase, v11('{"k":"cofre"}'))
    const token = memoria('config.remoteToken', JSON.stringify({ safeStorage: v11('tok-celular') }), [['safeStorage'], ['enc']])
    const nada = memoria('config.ollama.apiKey', null, [['safeStorage']])
    const r = await migrarSegredos(
      [lugarArquivo('banco', bootstrap, [['local', 'encryptedPassword'], ['postgres', 'encryptedPassword']]), lugarArquivo('cofre', frase, [[]]), token, nada],
      'ida',
      chaveiro,
      p
    )
    expect(r).toEqual({ ok: true, trocados: 3, ilegiveis: [] })
    const b = JSON.parse(readFileSync(bootstrap, 'utf8'))
    expect(b.version).toBe(2)
    expect(b.local.port).toBe(5)
    expect(abrirV10(Buffer.from(b.local.encryptedPassword, 'base64'))).toBe('senha-pg')
    expect(abrirV10(Buffer.from(readFileSync(frase, 'utf8'), 'base64'))).toBe('{"k":"cofre"}')
    expect(abrirV10(Buffer.from(JSON.parse(token.valor!).safeStorage, 'base64'))).toBe('tok-celular')
    expect(existsSync(join(p, 'segredos-antes.json'))).toBe(false)
    // De novo: nada a trocar.
    expect((await migrarSegredos([token], 'ida', chaveiro, p)).trocados).toBe(0)
  })

  it('um login que já não abria fica como estava e é avisado; os outros seguem', async () => {
    const p = pasta()
    const ruim = memoria('codexAuth', JSON.stringify({ enc: Buffer.concat([Buffer.from('v11'), Buffer.from('!x')]).toString('base64') }), [['enc']])
    const bom = memoria('config.kimi.apiKey', JSON.stringify({ safeStorage: v11('k') }), [['safeStorage']])
    const antes = ruim.valor
    const r = await migrarSegredos([ruim, bom], 'ida', chaveiro, p)
    expect(r).toEqual({ ok: true, trocados: 1, ilegiveis: ['codexAuth'] })
    expect(ruim.valor).toBe(antes)
  })

  it('falha no meio: tudo o que já foi trocado volta ao original e a cópia de segurança fica', async () => {
    const p = pasta()
    const a = memoria('a', JSON.stringify({ enc: v11('A') }), [['enc']])
    const b = memoria('b', JSON.stringify({ enc: v11('B') }), [['enc']])
    const originalA = a.valor
    b.gravar = async () => {
      throw new Error('disco cheio')
    }
    const r = await migrarSegredos([a, b], 'ida', chaveiro, p)
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/disco cheio/)
    expect(a.valor).toBe(originalA)
    const copia = JSON.parse(readFileSync(join(p, 'segredos-antes.json'), 'utf8'))
    expect(copia.map((c: { nome: string }) => c.nome)).toEqual(['a', 'b'])
  })

  it('outra parte do app gravou no meio: não sobrescreve o valor novo', async () => {
    const p = pasta()
    const a = memoria('a', JSON.stringify({ enc: v11('A') }), [['enc']])
    let leituras = 0
    const ler = a.ler
    a.ler = async () => (++leituras === 2 ? JSON.stringify({ enc: v11('NOVO') }) : ler())
    const r = await migrarSegredos([a], 'ida', chaveiro, p)
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/mudou/)
  })

  it('volta: v10 vira o formato do chaveiro; sem chaveiro agora, nada muda', async () => {
    const p = pasta()
    const a = memoria('a', JSON.stringify({ safeStorage: v10('segredo') }), [['safeStorage']])
    expect(await migrarSegredos([a], 'volta', chaveiro, p)).toEqual({ ok: true, trocados: 1, ilegiveis: [] })
    expect(chaveiro.abrir(Buffer.from(JSON.parse(a.valor!).safeStorage, 'base64'))).toBe('segredo')
    expect(JSON.parse(a.valor!).safeStorage.startsWith('djEx')).toBe(true)
    const b = memoria('b', JSON.stringify({ safeStorage: v10('s') }), [['safeStorage']])
    const semChaveiro: CifraSistema = { abrir: chaveiro.abrir, fechar: (t) => cifrarV10(t) }
    expect(await migrarSegredos([b], 'volta', semChaveiro, p)).toEqual({ ok: true, trocados: 0, ilegiveis: [] })
  })
})
