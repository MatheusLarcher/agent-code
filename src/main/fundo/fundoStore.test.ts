import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFundoStore } from './fundoStore'

let dir: string
let file: string
const base = { convId: 'c1', cwd: 'C:\\proj', titulo: 'Books', objetivo: '66 books', retomar: 'python gerar.py --pular-existentes' }
const silencio = (): void => {}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fundo-store-'))
  file = join(dir, 'sub', 'fundo.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('createFundoStore', () => {
  it('começa vazio sem arquivo e grava ao registrar (sem sobrar .tmp)', () => {
    const s = createFundoStore(file, silencio)
    expect(s.listar()).toEqual([])
    const t = s.registrar({ ...base, pid: 123, log: 'C:\\proj\\progresso.log', marcaFim: 'FIM' })
    expect(t).toMatchObject({ estado: 'ativo', pid: 123, paradoMin: 20, retomadas: 0, pendente: null })
    expect(existsSync(file)).toBe(true)
    expect(readdirSync(join(dir, 'sub'))).toEqual(['fundo.json'])
    const outro = createFundoStore(file, silencio)
    expect(outro.obter(t.id)).toEqual(t)
  })

  it('mesmo id da mesma conversa atualiza, volta a ativo e limpa pendente', () => {
    const s = createFundoStore(file, silencio)
    const t = s.registrar({ ...base, pid: 1 })
    s.atualizar(t.id, { estado: 'desistiu', pendente: { motivo: 'parou', desde: 'x' }, retomadas: 2 })
    const de = s.registrar({ ...base, id: t.id, pid: 2 })
    expect(de).toMatchObject({ id: t.id, pid: 2, estado: 'ativo', pendente: null, retomadas: 2 })
    expect(s.listar()).toHaveLength(1)
  })

  it('id de outra conversa nunca é sobrescrito', () => {
    const s = createFundoStore(file, silencio)
    const t = s.registrar({ ...base })
    const outro = s.registrar({ ...base, convId: 'c2', id: t.id })
    expect(outro.id).not.toBe(t.id)
    expect(s.obter(t.id)?.convId).toBe('c1')
  })

  it('atualizar não troca id nem conversa; id desconhecido devolve null', () => {
    const s = createFundoStore(file, silencio)
    const t = s.registrar({ ...base })
    const u = s.atualizar(t.id, { id: 'x', convId: 'c9', retomadas: 3 })
    expect(u).toMatchObject({ id: t.id, convId: 'c1', retomadas: 3 })
    expect(s.atualizar('nada', { retomadas: 1 })).toBeNull()
  })

  it('arquivo corrompido: renomeia, loga e começa vazio', () => {
    const s0 = createFundoStore(file, silencio)
    s0.registrar({ ...base })
    writeFileSync(file, '{ quebrado', 'utf8')
    const linhas: string[] = []
    const s = createFundoStore(file, (l) => linhas.push(l))
    expect(s.listar()).toEqual([])
    expect(readdirSync(join(dir, 'sub')).some((n) => n.startsWith('fundo.json.corrompido-'))).toBe(true)
    expect(linhas.join()).toMatch(/corrompido/)
  })

  it('poda encerrados com mais de 7 dias e mantém ativos velhos', () => {
    const velho = new Date(Date.now() - 8 * 24 * 3600_000).toISOString()
    const item = (id: string, estado: string): object => ({
      ...base, id, estado, pid: null, log: null, marcaFim: null, paradoMin: 20, criadoEm: velho, atualizadoEm: velho,
      retomadas: 0, acordadoEm: null, ultimoMotivo: null, pendente: null
    })
    const f2 = join(dir, 'f2.json')
    writeFileSync(f2, JSON.stringify({ versao: 1, trabalhos: [item('a', 'ativo'), item('b', 'concluido'), item('c', 'desistiu')] }), 'utf8')
    const s = createFundoStore(f2, silencio)
    expect(s.listar().map((t) => t.id)).toEqual(['a'])
    s.registrar({ ...base })
    expect(JSON.parse(readFileSync(f2, 'utf8')).trabalhos).toHaveLength(2)
  })
})
