import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildFundoTools } from './fundoMcp'
import { createFundoStore, type FundoStore } from './fundoStore'

let dir: string
let store: FundoStore

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fundo-mcp-'))
  store = createFundoStore(join(dir, 'fundo.json'), () => {})
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

type Result = { content: { text?: string }[] }
async function call(convId: string, name: string, args: Record<string, unknown>): Promise<string> {
  const found = buildFundoTools({ store, convId, cwd: 'C:\\proj' }).find((t) => t.name === name)
  if (!found) throw new Error(`sem ferramenta ${name}`)
  const r = (await found.handler(args as never, undefined)) as Result
  return r.content.map((p) => p.text ?? '').join('\n')
}

const LOG = join(tmpdir(), 'progresso.log')
const basico = { titulo: 'Books', objetivo: '66 books', retomar: 'python gerar.py --pular' }

describe('MCP fundo', () => {
  it('expõe as três ferramentas e a descrição ensina quando usar', () => {
    const tools = buildFundoTools({ store, convId: 'c1', cwd: 'C:\\proj' })
    expect(tools.map((t) => t.name)).toEqual(['fundo_registrar', 'fundo_concluir', 'fundo_listar'])
    expect(tools[0].description).toMatch(/Start-Process/)
    expect(tools[0].description).toMatch(/mesmo id/i)
  })

  it('registra com conversa fixa e relança com o mesmo id', async () => {
    const r = await call('c1', 'fundo_registrar', { ...basico, pid: 10, log: LOG, marca_fim: 'FIM$', parado_min: 30 })
    expect(r).toMatch(/Registrado/)
    const [t] = store.listar()
    expect(t).toMatchObject({ convId: 'c1', cwd: 'C:\\proj', pid: 10, log: LOG, marcaFim: 'FIM$', paradoMin: 30 })
    await call('c1', 'fundo_registrar', { ...basico, id: t.id, pid: 11 })
    expect(store.listar()).toHaveLength(1)
    expect(store.obter(t.id)?.pid).toBe(11)
  })

  it('recusa regex inválida, log relativo e id de outra conversa', async () => {
    expect(await call('c1', 'fundo_registrar', { ...basico, marca_fim: '(' })).toMatch(/regex válida/)
    expect(await call('c1', 'fundo_registrar', { ...basico, log: 'progresso.log' })).toMatch(/absoluto/)
    const t = store.registrar({ ...basico, convId: 'c2', cwd: 'x' })
    expect(await call('c1', 'fundo_registrar', { ...basico, id: t.id })).toMatch(/outra conversa/)
    expect(store.listar()).toHaveLength(1)
  })

  it('concluir só na conversa dona; listar só desta conversa', async () => {
    const meu = store.registrar({ ...basico, convId: 'c1', cwd: 'x' })
    const alheio = store.registrar({ ...basico, titulo: 'Alheio', convId: 'c2', cwd: 'x' })
    expect(await call('c1', 'fundo_concluir', { id: alheio.id, resumo: 'ok' })).toMatch(/Não deu/)
    expect(store.obter(alheio.id)?.estado).toBe('ativo')
    expect(await call('c1', 'fundo_concluir', { id: meu.id, resumo: '66 prontos' })).toMatch(/Concluído/)
    expect(store.obter(meu.id)?.estado).toBe('concluido')
    const lista = await call('c1', 'fundo_listar', {})
    expect(lista).toContain(meu.id)
    expect(lista).not.toContain('Alheio')
    expect(await call('c3', 'fundo_listar', {})).toMatch(/Nenhum trabalho/)
  })
})
