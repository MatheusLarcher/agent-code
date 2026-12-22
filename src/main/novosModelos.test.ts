import { describe, expect, it, vi } from 'vitest'
import { buscarNovosModelos, idsConhecidos, modelosNovos, type ModeloListado } from './novosModelos'

// A lista real de /v1/models em 21/12/2026 (campos extras como `line` são ignorados).
const HOJE: ModeloListado[] = [
  { id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', created_at: '2026-12-21T00:00:00Z' },
  { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', created_at: '2026-12-21T00:00:00Z' },
  { id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2', created_at: '2026-11-09T00:00:00Z' },
  { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', created_at: '2026-10-01T00:00:00Z' },
  { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5', created_at: '2026-09-01T00:00:00Z' },
  { id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-09-01T00:00:00Z' },
  { id: 'claude-sonnet-4-6', display_name: 'Claude Sonnet 4.6', created_at: '2026-02-17T00:00:00Z' },
  { id: 'claude-opus-4-5-20251101', display_name: 'Claude Opus 4.5', created_at: '2025-11-01T00:00:00Z' },
  { id: 'claude-haiku-4-5-20251001', display_name: 'Claude Haiku 4.5', created_at: '2025-10-01T00:00:00Z' }
]
const SEM_56 = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2', 'claude-haiku-5-5'])

describe('modelosNovos', () => {
  it('com os conhecidos sem 5.6, devolve Sonnet 5.6 e Opus 5.6 e ignora os antigos desconhecidos', () => {
    const r = modelosNovos(HOJE, SEM_56)
    expect(r.map((m) => m.id).sort()).toEqual(['claude-opus-5-6', 'claude-sonnet-5-6'])
    expect(r[0]).toMatchObject({ lancadoEm: '2026-12-21T00:00:00Z' })
    expect(r.find((m) => m.id === 'claude-opus-5-6')?.nome).toBe('Claude Opus 5.6')
  })

  it('com o 5.6 conhecido, não há novo', () => {
    expect(modelosNovos(HOJE, new Set([...SEM_56, 'claude-opus-5-6', 'claude-sonnet-5-6']))).toEqual([])
  })

  it('nenhum conhecido na lista = nada', () => {
    expect(modelosNovos(HOJE, new Set(['outro']))).toEqual([])
  })

  it('ordena do mais novo', () => {
    const lista = [...HOJE, { id: 'claude-x-9', display_name: 'X', created_at: '2027-01-05T00:00:00Z' }]
    expect(modelosNovos(lista, SEM_56)[0].id).toBe('claude-x-9')
  })

  it('os conhecidos do app incluem o que o seletor lista', () => {
    expect(idsConhecidos().has('claude-fable-5-2')).toBe(true)
  })
})

const NOW = Date.parse('2026-12-21T12:00:00Z')
const cred = (expiresAt: number): string => JSON.stringify({ claudeAiOauth: { accessToken: 'tok-secreto', expiresAt } })
const resposta = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response

describe('buscarNovosModelos', () => {
  it('token expirado: nem chama a API', async () => {
    const fetch = vi.fn()
    const r = await buscarNovosModelos({ configDir: () => '/c', readFile: async () => cred(NOW - 1), now: () => NOW, fetch })
    expect(r).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sem credenciais: [] sem chamada', async () => {
    const fetch = vi.fn()
    const r = await buscarNovosModelos({ configDir: () => '/c', readFile: async () => { throw new Error('ENOENT') }, now: () => NOW, fetch })
    expect(r).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('manda o token só no header da Anthropic e lê a resposta', async () => {
    const fetch = vi.fn(async () => resposta(200, { data: HOJE.map((m) => ({ ...m, line: 'x' })), has_more: false }))
    await buscarNovosModelos({ configDir: () => '/c', readFile: async () => cred(NOW + 1000), now: () => NOW, fetch })
    expect(fetch).toHaveBeenCalledWith('https://api.anthropic.com/v1/models?limit=1000', expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer tok-secreto', 'anthropic-beta': 'oauth-2025-04-20' })
    }))
  })

  it('401 ou JSON inválido: [] e log sem o token', async () => {
    const log = vi.fn()
    for (const res of [resposta(401, {}), resposta(200, { data: 'nada' })]) {
      const r = await buscarNovosModelos({ configDir: () => '/c', readFile: async () => cred(NOW + 1000), now: () => NOW, fetch: vi.fn(async () => res), log })
      expect(r).toEqual([])
    }
    expect(log).toHaveBeenCalledTimes(2)
    expect(log.mock.calls.flat().join(' ')).not.toContain('tok-secreto')
  })

  it('erro de rede: []', async () => {
    const fetch = vi.fn(async () => { throw new Error('ECONNRESET') })
    const r = await buscarNovosModelos({ configDir: () => '/c', readFile: async () => cred(NOW + 1000), now: () => NOW, fetch, log: () => {} })
    expect(r).toEqual([])
  })
})
