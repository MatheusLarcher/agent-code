import { describe, expect, it } from 'vitest'
import type { MemoryProposeInput } from '../../memory/memoryModel'
import { aplicarMudancas, caminhoLivre, planejarMudancas, type PortaMover } from './bibliotecarioMover'
import type { FichaMemoria } from './fichas'

const datado = (extra = ''): string => `---\ncriada: 2026-12-01\nmodificada: 2026-12-01\n${extra}---\n# x\ntexto`
const ficha = (id: string, tema: string, nivel: FichaMemoria['nivel']): FichaMemoria => ({ id, tema, nivel }) as FichaMemoria

describe('planejar as mudanças de pasta', () => {
  it('vai para <tema>/<nível>/<nome>.md; quem já está no lugar ou não tem data fica', () => {
    const corpos = new Map([
      ['padaria/forno.md', datado()],
      ['padaria/curto-prazo/pao.md', datado()],
      ['solta.md', '# sem data'],
      ['obs.md', '# observação sem data']
    ])
    const m = planejarMudancas(
      [ficha('padaria/forno.md', 'padaria', 'medio'), ficha('padaria/curto-prazo/pao.md', 'padaria', 'curto'), ficha('solta.md', 'geral', 'longo'), ficha('obs.md', 'Horta Nova', 'observacao')],
      corpos
    )
    expect(m).toEqual([
      { de: 'obs.md', para: 'horta-nova/observacoes/obs.md' },
      { de: 'padaria/forno.md', para: 'padaria/medio-prazo/forno.md' }
    ])
  })

  it('pasta do disco com outra caixa (2D) acha a memória do banco (2d) e move pelo caminho do banco', () => {
    const m = planejarMudancas([ficha('2D/api.md', '2d-acessos', 'medio')], new Map([['2d/api.md', datado()]]))
    expect(m).toEqual([{ de: '2d/api.md', para: '2d-acessos/medio-prazo/api.md' }])
  })

  it('caminho ocupado ganha sufixo', () => {
    expect(caminhoLivre('a/b.md', new Set(['a/b.md', 'a/b-2.md']))).toBe('a/b-3.md')
  })
})

describe('aplicar as mudanças', () => {
  function porta(inicial: Array<{ relPath: string; body: string }>) {
    let rev = 1
    const db = new Map(inicial.map((e) => [e.relPath, { ...e, title: 't', hook: 'h', revision: rev, status: 'active' as 'active' | 'retired' }]))
    const fila: MemoryProposeInput[] = []
    const p: PortaMover = {
      propose: async (i) => void fila.push(i),
      applyPending: async () => {
        for (const i of fila.splice(0)) {
          if (i.op === 'create') db.set(i.relPath, { relPath: i.relPath, body: i.body!, title: 't', hook: 'h', revision: ++rev, status: 'active' })
          if (i.op === 'retire') db.get(i.relPath)!.status = 'retired'
          if (i.op === 'update') Object.assign(db.get(i.relPath)!, { body: i.body, revision: ++rev })
        }
      },
      listEntries: async (q) => [...db.values()].filter((e) => !q?.status || e.status === q.status)
    }
    return { p, db }
  }

  it('cria no lugar novo, aposenta a antiga e corrige os links das outras', async () => {
    const { p, db } = porta([
      { relPath: 'padaria/forno.md', body: datado() },
      { relPath: 'padaria/pao.md', body: datado('relacionadas:\n  - "padaria/forno.md"\n') }
    ])
    const r = await aplicarMudancas([{ de: 'padaria/forno.md', para: 'padaria/medio-prazo/forno.md' }], p, async (i) => i)
    expect(r).toEqual({ feitas: [{ de: 'padaria/forno.md', para: 'padaria/medio-prazo/forno.md' }], falhas: 0, pendentes: 0 })
    expect(db.get('padaria/forno.md')!.status).toBe('retired')
    expect(db.get('padaria/medio-prazo/forno.md')!.body).toBe(datado())
    expect(db.get('padaria/pao.md')!.body).toContain('padaria/medio-prazo/forno.md')
  })

  it('respeita o teto e conta o resto como pendente', async () => {
    const { p } = porta([{ relPath: 'a.md', body: datado() }, { relPath: 'b.md', body: datado() }])
    const r = await aplicarMudancas([{ de: 'a.md', para: 'geral/longo-prazo/a.md' }, { de: 'b.md', para: 'geral/longo-prazo/b.md' }], p, async (i) => i, 1)
    expect(r.feitas).toHaveLength(1)
    expect(r.pendentes).toBe(1)
  })
})
