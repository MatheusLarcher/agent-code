import { describe, expect, it, vi } from 'vitest'
import type { Conversation } from '../types'
import { answerPlanSuggestion, planProjectsOf, PLAN_SUGGEST_HERE_TEXT, startOfficePlan } from './officePlanStart'

const conv = (id: string, cwd: string, extra: Partial<Conversation> = {}): Conversation => ({ id, cwd, title: id, messages: [] }) as unknown as Conversation & typeof extra

describe('planejar pelo Escritório (startOfficePlan)', () => {
  it('cria o plano no main ("Sem nome", slug livre), a conversa de planejamento e manda o pedido como 1ª mensagem', async () => {
    const api = { planningList: vi.fn(async () => ({ ok: true as const, slugs: ['plano-x'] })), planningCreate: vi.fn(async (_req: { projectCwd: string; slug: string; titulo: string }) => ({ ok: true as const })) }
    const made = conv('cp', 'C:\\loja')
    const create = vi.fn(() => made)
    const send = vi.fn()
    const notify = vi.fn()
    expect(await startOfficePlan('C:\\loja', '  checkout com Pix  ', { api, create, send, notify })).toBe('cp')
    const req = api.planningCreate.mock.calls[0][0]
    expect(req).toMatchObject({ projectCwd: 'C:\\loja', titulo: 'Sem nome' })
    expect(req.slug).toMatch(/^plano-\d{8}-\d{4}/)
    expect(create).toHaveBeenCalledWith(req.slug, 'Sem nome')
    expect(send).toHaveBeenCalledWith(made, 'checkout com Pix')
    expect(notify).not.toHaveBeenCalled()
  })

  it('sem pedido não manda mensagem; falha no main vira aviso e null', async () => {
    const send = vi.fn()
    const ok = { planningList: async () => ({ ok: true as const, slugs: [] }), planningCreate: async () => ({ ok: true as const }) }
    expect(await startOfficePlan('C:\\a', '', { api: ok, create: () => conv('c', 'C:\\a'), send, notify: vi.fn() })).toBe('c')
    expect(send).not.toHaveBeenCalled()
    const notify = vi.fn()
    const bad = { planningList: async () => ({ ok: true as const, slugs: [] }), planningCreate: async () => ({ ok: false as const, code: 'invalid' as const, message: 'pasta inválida' }) }
    expect(await startOfficePlan('C:\\a', 'x', { api: bad, create: vi.fn(), send, notify })).toBeNull()
    expect(notify).toHaveBeenCalledWith('erro', 'Não consegui criar o planejamento: pasta inválida')
  })

  it('planProjectsOf: as pastas das conversas, sem repetir e sem a Central, pelo nome', () => {
    const list = planProjectsOf([conv('a', 'C:\\x\\loja'), conv('b', 'C:\\x\\loja'), conv('c', 'C:\\x\\api'), conv('central', ''), { ...conv('central', 'C:\\x'), mode: 'central' } as Conversation])
    expect(list).toEqual([
      { cwd: 'C:\\x\\api', name: 'api' },
      { cwd: 'C:\\x\\loja', name: 'loja' }
    ])
    // As pastas do sandbox ficam de fora (como no "Novo planejamento" da barra lateral).
    expect(planProjectsOf([conv('a', 'C:\\x\\loja'), conv('s', 'C:\\sbx\\2026-10-04_18-55_9e68')], 'C:\\sbx')).toEqual([{ cwd: 'C:\\x\\loja', name: 'loja' }])
  })
})

describe('cartão "Planejar antes de fazer?" (answerPlanSuggestion)', () => {
  const api = () => ({ planningList: vi.fn(async () => ({ ok: true as const, slugs: [] })), planningCreate: vi.fn(async () => ({ ok: true as const })) })
  const chat = (choice?: 'plan' | 'here'): Conversation =>
    ({
      id: 'c1',
      cwd: 'C:\loja',
      title: 'c1',
      messages: [
        { kind: 'user', id: 'u0', text: 'oi' },
        { kind: 'user', id: 'u1', text: 'cria o módulo de estoque inteiro', images: ['data:image/png;base64,AA'] },
        { kind: 'user', id: 'u2', text: 'ajuste no meio', injected: true },
        { kind: 'plan-suggest', id: 's1', motivo: 'muitas telas', ...(choice ? { choice } : {}) }
      ]
    } as unknown as Conversation)
  const deps = (over: Record<string, unknown> = {}) => {
    const made = conv('plan', 'C:\loja')
    return { api: api(), notify: vi.fn(), create: vi.fn(() => made), send: vi.fn(), mark: vi.fn(), stop: vi.fn(), reply: vi.fn(), busy: true, made, ...over }
  }

  it('"Planejar": grava a escolha, para o turno e manda o MESMO pedido (o último antes do cartão, sem ajuste injetado) ao Planejamento', async () => {
    const d = deps()
    expect(await answerPlanSuggestion(chat(), 's1', 'plan', d)).toBe('plan')
    expect(d.mark).toHaveBeenCalledWith('plan')
    expect(d.stop).toHaveBeenCalledTimes(1)
    expect(d.mark.mock.invocationCallOrder[0]).toBeLessThan(d.stop.mock.invocationCallOrder[0])
    expect(d.stop.mock.invocationCallOrder[0]).toBeLessThan(d.api.planningCreate.mock.invocationCallOrder[0])
    expect(d.send).toHaveBeenCalledWith(d.made, 'cria o módulo de estoque inteiro')
    expect(d.reply).not.toHaveBeenCalled()
  })

  it('"Planejar" com a conversa já parada não chama o Parar', async () => {
    const d = deps({ busy: false })
    await answerPlanSuggestion(chat(), 's1', 'plan', d)
    expect(d.stop).not.toHaveBeenCalled()
    expect(d.send).toHaveBeenCalledTimes(1)
  })

  it('"Fazer aqui": grava a escolha e responde na conversa, sem planejamento', async () => {
    const d = deps()
    expect(await answerPlanSuggestion(chat(), 's1', 'here', d)).toBeNull()
    expect(d.mark).toHaveBeenCalledWith('here')
    expect(d.reply).toHaveBeenCalledWith(PLAN_SUGGEST_HERE_TEXT)
    expect(d.stop).not.toHaveBeenCalled()
    expect(d.api.planningCreate).not.toHaveBeenCalled()
  })

  it('cartão já respondido (ex.: clique no PC e no celular) ou que não existe: nada acontece', async () => {
    for (const [c, id] of [[chat('here'), 's1'], [chat(), 'outro']] as const) {
      const d = deps()
      expect(await answerPlanSuggestion(c, id, 'plan', d)).toBeNull()
      expect(d.mark).not.toHaveBeenCalled()
      expect(d.stop).not.toHaveBeenCalled()
      expect(d.api.planningCreate).not.toHaveBeenCalled()
    }
  })
})
