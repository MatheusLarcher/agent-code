import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./storage', () => ({ loadConversationsByIds: vi.fn(async () => []) }))

import { handleFundoRetomar, type FundoRetomadaDeps } from './useFundoRetomada'
import { loadConversationsByIds } from './storage'
import type { Conversation } from './types'

const conv = (id: string, extra: Partial<Conversation> = {}): Conversation =>
  ({
    id,
    title: 't',
    cwd: 'C:\\p',
    model: 'm',
    sdkSessionId: null,
    messages: [],
    tokens: { context: 0, output: 0, cost: 0 },
    createdAt: 1,
    updatedAt: 1,
    ...extra
  }) as Conversation

function deps(list: Conversation[] = []) {
  const d = {
    convsRef: { current: list },
    addLoaded: vi.fn((_conv: Conversation) => {}),
    dispatch: vi.fn(async (_conv: Conversation, _texto: string) => {})
  }
  return d satisfies FundoRetomadaDeps
}

describe('handleFundoRetomar', () => {
  beforeEach(() => {
    vi.mocked(loadConversationsByIds).mockReset()
    vi.mocked(loadConversationsByIds).mockResolvedValue([])
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('conversa já na tela: despacha o texto nela, sem ir ao banco', async () => {
    const a = conv('a')
    const d = deps([a])
    expect(await handleFundoRetomar(d, { convId: 'a', texto: 'o build terminou' })).toBe(true)
    expect(d.dispatch).toHaveBeenCalledWith(a, 'o build terminou')
    expect(loadConversationsByIds).not.toHaveBeenCalled()
    expect(d.addLoaded).not.toHaveBeenCalled()
  })

  it('conversa só no banco: carrega, põe na tela e despacha', async () => {
    const b = conv('b')
    vi.mocked(loadConversationsByIds).mockResolvedValue([b])
    const d = deps([conv('a')])
    expect(await handleFundoRetomar(d, { convId: 'b', texto: 'retome' })).toBe(true)
    expect(loadConversationsByIds).toHaveBeenCalledWith(['b'])
    expect(d.addLoaded).toHaveBeenCalledWith(b)
    expect(d.convsRef.current[0]).toBe(b)
    expect(d.dispatch).toHaveBeenCalledWith(b, 'retome')
  })

  it('conversa inexistente: ignora, sem criar nem despachar', async () => {
    const d = deps()
    expect(await handleFundoRetomar(d, { convId: 'sumiu', texto: 'x' })).toBe(false)
    expect(d.addLoaded).not.toHaveBeenCalled()
    expect(d.dispatch).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalled()
  })

  it('falha ao ler o banco conta como não encontrada', async () => {
    vi.mocked(loadConversationsByIds).mockRejectedValue(new Error('db'))
    const d = deps()
    expect(await handleFundoRetomar(d, { convId: 'x', texto: 'x' })).toBe(false)
    expect(d.dispatch).not.toHaveBeenCalled()
  })

  it('Central (por id ou por modo) não recebe', async () => {
    const d = deps([conv('central'), conv('c2', { mode: 'central' } as Partial<Conversation>)])
    expect(await handleFundoRetomar(d, { convId: 'central', texto: 'x' })).toBe(false)
    expect(await handleFundoRetomar(d, { convId: 'c2', texto: 'x' })).toBe(false)
    expect(d.dispatch).not.toHaveBeenCalled()
  })

  it('mensagem malformada ou texto vazio é ignorada', async () => {
    const d = deps([conv('a')])
    expect(await handleFundoRetomar(d, { convId: 'a', texto: '   ' })).toBe(false)
    expect(await handleFundoRetomar(d, { convId: 1, texto: 'x' } as unknown as { convId: string; texto: string })).toBe(false)
    expect(await handleFundoRetomar(d, null as unknown as { convId: string; texto: string })).toBe(false)
    expect(d.dispatch).not.toHaveBeenCalled()
  })
})
