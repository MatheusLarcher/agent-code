// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { WorktreeChannels } from '../../shared/worktreeIpc'
import { registerWorktreeIpc, type WorktreeIpcDeps } from './worktreeIpc'

const tarefa = { nome: 'Tela', slug: 'tela', branch: 'tarefa/tela', pasta: 'C:/p.tarefas/tela', base: 'main', criadaEm: 0 }

function mundo(over: Partial<WorktreeIpcDeps> = {}) {
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>()
  const deps: WorktreeIpcDeps = {
    ipcMain: { handle: (c, l) => void handlers.set(c, l) },
    projetoConhecido: () => true,
    criar: vi.fn(async () => tarefa),
    remover: vi.fn(async () => ({ ok: true as const })),
    juntar: vi.fn(async () => ({ ok: true, mensagem: 'juntada' })),
    projetoOcupado: vi.fn(async () => false),
    push: vi.fn(async () => ({ ok: true })),
    origem: vi.fn(async () => 'https://github.com/erick/loja.git'),
    token: vi.fn(async () => 'tk'),
    abrirPr: vi.fn(async () => ({ numero: 34, url: 'u', estado: 'aberto' as const })),
    estadoPr: vi.fn(async () => 'aprovado' as const),
    issues: vi.fn(async () => []),
    ...over
  }
  registerWorktreeIpc(deps)
  const chamar = (canal: string, req: unknown) => handlers.get(canal)!({}, req)
  return { deps, chamar }
}

describe('canais das tarefas com worktree', () => {
  it('criar valida a entrada: projeto conhecido e nome não vazio', async () => {
    const { chamar, deps } = mundo({ projetoConhecido: () => false })
    expect(await chamar(WorktreeChannels.criar, { projeto: 'C:/p', nome: 'Tela', base: 'main' })).toMatchObject({ ok: false })
    expect(await chamar(WorktreeChannels.criar, { projeto: 'relativo', nome: 'Tela', base: 'main' })).toMatchObject({ ok: false })
    expect(deps.criar).not.toHaveBeenCalled()
    const ok = mundo()
    expect(await ok.chamar(WorktreeChannels.criar, { projeto: 'C:/p', nome: '  ', base: 'main' })).toMatchObject({ ok: false })
    expect(await ok.chamar(WorktreeChannels.criar, { projeto: 'C:/p', nome: 'Tela', base: 'main' })).toEqual({ ok: true, valor: tarefa })
  })

  it('juntar recusa com o agente trabalhando no projeto', async () => {
    const { chamar, deps } = mundo({ projetoOcupado: vi.fn(async () => true) })
    expect(await chamar(WorktreeChannels.juntar, { projeto: 'C:/p', tarefa })).toMatchObject({ ok: false, mensagem: expect.stringMatching(/agente/) })
    expect(deps.juntar).not.toHaveBeenCalled()
  })

  it('abrir PR: push da pasta da tarefa e PR no repositório do origin', async () => {
    const { chamar, deps } = mundo()
    expect(await chamar(WorktreeChannels.abrirPr, { projeto: 'C:/p', tarefa, corpo: 'c' })).toEqual({ ok: true, valor: { numero: 34, url: 'u', estado: 'aberto' } })
    expect(deps.push).toHaveBeenCalledWith('C:/p.tarefas/tela')
    expect(deps.abrirPr).toHaveBeenCalledWith('erick', 'loja', tarefa, 'c', 'tk')
  })

  it('abrir PR sem GitHub conectado: mensagem e nada de push', async () => {
    const { chamar, deps } = mundo({ token: vi.fn(async () => null) })
    expect(await chamar(WorktreeChannels.abrirPr, { projeto: 'C:/p', tarefa, corpo: '' })).toMatchObject({ ok: false, mensagem: expect.stringMatching(/Conecte o GitHub/) })
    expect(deps.push).not.toHaveBeenCalled()
  })

  it('push recusado: não cria o PR', async () => {
    const { chamar, deps } = mundo({ push: vi.fn(async () => ({ ok: false, message: 'rejeitado' })) })
    expect(await chamar(WorktreeChannels.abrirPr, { projeto: 'C:/p', tarefa, corpo: '' })).toMatchObject({ ok: false })
    expect(deps.abrirPr).not.toHaveBeenCalled()
  })
})
