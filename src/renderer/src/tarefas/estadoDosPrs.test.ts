import { describe, expect, it, vi } from 'vitest'
import { atualizarEstadosDosPrs, prsParaConsultar } from './estadoDosPrs'
import type { Conversation } from '../types'

const t = (pr?: object) => ({ nome: 'L', slug: 'l', branch: 'tarefa/l', pasta: 'x', base: 'main', criadaEm: 0, ...(pr ? { pr } : {}) })
const c = (id: string, tarefa?: object) => ({ id, cwd: 'C:/p', ...(tarefa ? { tarefa } : {}) }) as unknown as Conversation

describe('estado dos PRs', () => {
  it('só consulta PR aberto ou aprovado, um por tarefa', () => {
    const lista = prsParaConsultar([
      c('1', t({ numero: 3, url: 'u', estado: 'aberto' })),
      c('2', t({ numero: 3, url: 'u', estado: 'aberto' })),
      c('3', t({ numero: 4, url: 'u', estado: 'juntado' })),
      c('4', t()),
      c('5')
    ])
    expect(lista).toEqual([{ projeto: 'C:/p', numero: 3, slug: 'l', ids: ['1', '2'] }])
  })
  it('sem PR aberto, nenhuma consulta', async () => {
    const api = { worktreeEstadoPr: vi.fn() }
    await atualizarEstadosDosPrs([c('1', t())], api, vi.fn())
    expect(api.worktreeEstadoPr).not.toHaveBeenCalled()
  })
  it('estado mudou: atualiza as conversas da tarefa', async () => {
    const api = { worktreeEstadoPr: vi.fn(async () => ({ ok: true as const, valor: 'juntado' as const })) }
    const atualizar = vi.fn()
    await atualizarEstadosDosPrs([c('1', t({ numero: 3, url: 'u', estado: 'aberto' }))], api, atualizar)
    expect(atualizar).toHaveBeenCalledWith(['1'], 'juntado')
  })
})
