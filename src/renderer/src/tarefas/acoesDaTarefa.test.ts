import { describe, expect, it, vi } from 'vitest'
import { executarAcao, type AcoesDeps } from './acoesDaTarefa'
import type { Conversation } from '../types'

const t = { nome: 'Login', slug: 'login', branch: 'tarefa/login', pasta: 'C:/p.tarefas/login', base: 'main', criadaEm: 0 }
const convs = [{ id: 'c1', title: 'faz a tela', cwd: 'C:/p', tarefa: t }] as unknown as Conversation[]

function deps(over: Partial<AcoesDeps> = {}): AcoesDeps & { patches: [string[], Partial<Conversation>][] } {
  const patches: [string[], Partial<Conversation>][] = []
  return {
    patches,
    api: {
      worktreeAbrirPr: vi.fn(async () => ({ ok: true as const, valor: { numero: 34, url: 'u', estado: 'aberto' as const } })),
      worktreeJuntar: vi.fn(async () => ({ ok: true as const, valor: 'juntada' })),
      worktreeRemover: vi.fn(async () => ({ ok: true as const, valor: { removida: true, arquivos: [] } })),
      openInFolder: vi.fn(async () => ({ ok: true }))
    },
    confirmar: vi.fn(async () => true),
    avisar: vi.fn(),
    atualizar: (ids, patch) => void patches.push([ids, patch]),
    ...over
  }
}

describe('ações da tarefa', () => {
  it('abrir PR grava o PR nas conversas da tarefa', async () => {
    const d = deps()
    await executarAcao(d, 'C:/p', 'abrir-pr', t, convs)
    expect(d.patches).toEqual([[['c1'], { tarefa: { ...t, pr: { numero: 34, url: 'u', estado: 'aberto' } } }]])
    expect(d.avisar).toHaveBeenCalledWith('sucesso', 'PR #34 aberto no GitHub.')
  })

  it('falha mostra a mensagem do app e não grava nada', async () => {
    const d = deps({ api: { ...deps().api, worktreeAbrirPr: vi.fn(async () => ({ ok: false as const, mensagem: 'Conecte o GitHub' })) } })
    await executarAcao(d, 'C:/p', 'abrir-pr', t, convs)
    expect(d.patches).toEqual([])
    expect(d.avisar).toHaveBeenCalledWith('erro', 'Conecte o GitHub')
  })

  it('remover pergunta; com mudanças pergunta de novo listando; removida tira a tarefa das conversas', async () => {
    const remover = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, valor: { removida: false, arquivos: ['a.ts'] } })
      .mockResolvedValueOnce({ ok: true, valor: { removida: true, arquivos: [] } })
    const d = deps({ api: { ...deps().api, worktreeRemover: remover } })
    await executarAcao(d, 'C:/p', 'remover', t, convs)
    expect(d.confirmar).toHaveBeenCalledTimes(2)
    expect(String((d.confirmar as ReturnType<typeof vi.fn>).mock.calls[1][0].message)).toContain('a.ts')
    expect(remover.mock.calls[1][0]).toMatchObject({ forcar: true })
    expect(d.patches).toEqual([[['c1'], { tarefa: undefined }]])
  })

  it('remover cancelado: nada acontece', async () => {
    const d = deps({ confirmar: vi.fn(async () => false) })
    await executarAcao(d, 'C:/p', 'remover', t, convs)
    expect(d.api.worktreeRemover).not.toHaveBeenCalled()
  })

  it('abrir a pasta abre a pasta da tarefa', async () => {
    const d = deps()
    await executarAcao(d, 'C:/p', 'abrir-pasta', t, convs)
    expect(d.api.openInFolder).toHaveBeenCalledWith('C:/p.tarefas/login')
  })
})
