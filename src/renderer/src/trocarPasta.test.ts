import { describe, expect, it, vi } from 'vitest'
import { moverConversas, trocarPastaDoProjeto, type TrocarPastaDeps } from './trocarPasta'
import type { Conversation } from './types'

const conv = (id: string, cwd: string, extra: object = {}): Conversation =>
  ({ id, cwd, messages: [], projectId: 'p', projectSignature: 's', projectRemoteGit: 'g', ...extra }) as unknown as Conversation

describe('moverConversas', () => {
  it('pasta antiga ainda existe: move e tira a identidade; as outras ficam intactas', () => {
    const outra = conv('b', '/outra')
    const [a, b] = moverConversas([conv('a', '/x', { handoffPlan: { projectCwd: '/x', slug: 'p1', titulo: '', prompts: [] } }), outra], '/x', '/y', true)
    expect(a).toMatchObject({ cwd: '/y', handoffPlan: { projectCwd: '/y' } })
    expect(a).not.toHaveProperty('projectId')
    expect(a).not.toHaveProperty('projectSignature')
    expect(a).not.toHaveProperty('projectRemoteGit')
    expect(b).toBe(outra)
  })

  it('pasta antiga sumiu: mantém a identidade', () => {
    expect(moverConversas([conv('a', '/x')], '/x', '/y', false)[0]).toMatchObject({ cwd: '/y', projectId: 'p', projectSignature: 's' })
  })
})

function deps(over: Partial<TrocarPastaDeps> = {}, api: Partial<TrocarPastaDeps['api']> = {}) {
  return {
    api: {
      pickDirectory: vi.fn(async () => '/y'),
      pathExists: vi.fn(async () => true),
      folderContents: vi.fn(async () => ({ total: 1, nomes: ['a.txt'], projetos: [], totalProjetos: 0 })),
      planningCopyPlans: vi.fn(async () => ({ ok: true as const, jaExistiam: [] })),
      ...api
    },
    carregar: vi.fn(async () => [conv('a', '/x'), conv('antiga', '/x', { planningSlug: 'p1' })]),
    atuais: () => [conv('a', '/x'), conv('b', '/outra')],
    ocupada: () => false,
    encerrar: vi.fn(async () => undefined),
    aplicar: vi.fn(),
    confirmar: vi.fn(async () => true),
    notify: vi.fn(),
    ...over
  }
}

describe('trocarPastaDoProjeto', () => {
  it('leva também as conversas não carregadas, copia os planos e encerra só as sessões do projeto', async () => {
    const d = deps()
    await trocarPastaDoProjeto('/x', d)
    expect(d.api.planningCopyPlans).toHaveBeenCalledWith({ projectCwd: '/y', from: '/x', slugs: ['p1'] })
    expect(d.confirmar).toHaveBeenCalledWith(expect.objectContaining({ detail: '/y\n\na.txt' }))
    expect(d.encerrar).toHaveBeenCalledTimes(2)
    expect(d.encerrar).toHaveBeenCalledWith('a')
    expect(d.encerrar).toHaveBeenCalledWith('antiga')
    expect(d.aplicar).toHaveBeenCalledWith('/x', '/y', expect.arrayContaining([expect.objectContaining({ id: 'antiga' })]), true)
  })

  it('não troca nada com agente trabalhando, escolha cancelada, mesma pasta, recusa ou falha', async () => {
    const casos = [
      deps({ ocupada: (id) => id === 'a' }),
      deps({}, { pickDirectory: async () => null }),
      deps({}, { pickDirectory: async () => '/x' }),
      deps({}, { pathExists: async () => false }),
      deps({ confirmar: async () => false }),
      deps({ carregar: async () => { throw new Error('banco fora') } }),
      deps({}, { planningCopyPlans: async () => ({ ok: false, code: 'io', message: 'disco' }) })
    ]
    for (const d of casos) {
      await trocarPastaDoProjeto('/x', d)
      expect(d.aplicar).not.toHaveBeenCalled()
      expect(d.encerrar).not.toHaveBeenCalled()
    }
  })
})
