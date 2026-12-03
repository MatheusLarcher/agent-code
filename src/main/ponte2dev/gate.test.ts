import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  MSG_INESPERADO,
  MSG_RECUSOU,
  MSG_SEM_CONEXAO,
  MSG_SEM_PONTE,
  MSG_TOKEN_VENCIDO,
  aprovarPonte2dev,
  decidirPermissao2dev,
  responderCartao2dev
} from './gate'
import type { Ponte2dev } from './ponteArquivo'

const ponte: Ponte2dev = { porta: 47321, token: 'tok_0123456789abcdef', base: 'http://127.0.0.1:47321/ponte' }
const ctx = { ponte, conversa: 'conv-1' }
const input = { pedido: 42, texto: 'oi' }

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })
}

function fetchCom(...respostas: Array<Response | Error>) {
  const fila = [...respostas]
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const r = fila.shift()
    if (!r) throw new Error('fetch inesperado')
    if (r instanceof Error) throw r
    return r
  })
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('decidirPermissao2dev', () => {
  it('manda ferramenta sem prefixo, entrada e conversa ao /ponte/preparar com o token', async () => {
    const f = fetchCom(resposta({ tipo: 'permitir' }))
    expect(await decidirPermissao2dev('mcp__2dev__pedidos_listar', input, ctx, { fetch: f })).toEqual({ tipo: 'permitir' })
    const [url, init] = f.mock.calls[0]!
    expect(url).toBe('http://127.0.0.1:47321/ponte/preparar')
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${ponte.token}`)
    expect(JSON.parse(String(init?.body))).toEqual({ ferramenta: 'pedidos_listar', entrada: input, conversa: 'conv-1' })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('negar → mensagem do 2Dev', async () => {
    const f = fetchCom(resposta({ tipo: 'negar', mensagem: 'Entre no 2Dev para usar as ferramentas do time.' }))
    expect(await decidirPermissao2dev('mcp__2dev__cofre_time_pedir_acesso', input, ctx, { fetch: f })).toEqual({
      tipo: 'negar',
      mensagem: 'Entre no 2Dev para usar as ferramentas do time.'
    })
  })

  it('perguntar → exibir com Ação e __confirmacao vindo da classe', async () => {
    const f = fetchCom(
      resposta({ tipo: 'perguntar', classe: 'segurar', chave: 'k1', exibir: { Cofre: 'Banco', __confirmacao: 'confirmar' } })
    )
    expect(await decidirPermissao2dev('mcp__2dev__cofre_gestao_apagar', input, ctx, { fetch: f })).toEqual({
      tipo: 'perguntar',
      chave: 'k1',
      exibir: { Ação: 'cofre_gestao_apagar', Cofre: 'Banco', __confirmacao: 'segurar' }
    })
  })

  it('o Ação do 2Dev vence o nome da ferramenta', async () => {
    const f = fetchCom(resposta({ tipo: 'perguntar', classe: 'confirmar', chave: 'k', exibir: { Ação: 'Cancelar pedido' } }))
    const d = await decidirPermissao2dev('mcp__2dev__pedidos_cancelar', input, ctx, { fetch: f })
    expect(d.tipo === 'perguntar' && d.exibir['Ação']).toBe('Cancelar pedido')
  })

  it('falha de rede → nega com a mensagem de conexão', async () => {
    const f = fetchCom(new TypeError('fetch failed'))
    expect(await decidirPermissao2dev('mcp__2dev__x', input, ctx, { fetch: f })).toEqual({ tipo: 'negar', mensagem: MSG_SEM_CONEXAO })
  })

  it('timeout de verdade → nega com a mensagem de conexão', async () => {
    const f = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(init.signal!.reason)))
    )
    expect(await decidirPermissao2dev('mcp__2dev__x', input, ctx, { fetch: f, timeoutMs: 20 })).toEqual({
      tipo: 'negar',
      mensagem: MSG_SEM_CONEXAO
    })
  })

  it('401 → token vencido (2Dev reiniciado)', async () => {
    const f = fetchCom(resposta({ erro: 'token' }, 401))
    expect(await decidirPermissao2dev('mcp__2dev__x', input, ctx, { fetch: f })).toEqual({ tipo: 'negar', mensagem: MSG_TOKEN_VENCIDO })
  })

  it.each([
    ['500', resposta({ tipo: 'permitir' }, 500)],
    ['tipo desconhecido', resposta({ tipo: 'talvez' })],
    ['perguntar sem chave', resposta({ tipo: 'perguntar', classe: 'confirmar', exibir: {} })],
    ['classe inválida', resposta({ tipo: 'perguntar', classe: 'leitura', chave: 'k', exibir: {} })],
    ['exibir com número', resposta({ tipo: 'perguntar', classe: 'confirmar', chave: 'k', exibir: { n: 1 } })],
    ['corpo não-JSON', new Response('ok', { status: 200 })]
  ])('%s → nega sem executar', async (_nome, r) => {
    expect(await decidirPermissao2dev('mcp__2dev__x', input, ctx, { fetch: fetchCom(r) })).toEqual({
      tipo: 'negar',
      mensagem: MSG_INESPERADO
    })
  })

  it('sessão sem ponte → nega sem chamar a rede', async () => {
    const f = fetchCom()
    expect(await decidirPermissao2dev('mcp__2dev__x', input, { ponte: null, conversa: 'c' }, { fetch: f })).toEqual({
      tipo: 'negar',
      mensagem: MSG_SEM_PONTE
    })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('aprovarPonte2dev', () => {
  it('true só com {ok:true}', async () => {
    expect(await aprovarPonte2dev(ponte, 'k', { fetch: fetchCom(resposta({ ok: true })) })).toBe(true)
    expect(await aprovarPonte2dev(ponte, 'k', { fetch: fetchCom(resposta({ ok: false })) })).toBe(false)
    expect(await aprovarPonte2dev(ponte, 'k', { fetch: fetchCom(new TypeError('x')) })).toBe(false)
  })
})

describe('responderCartao2dev', () => {
  it('allow → POST /ponte/aprovar {chave} e libera com a entrada ORIGINAL', async () => {
    const f = fetchCom(resposta({ ok: true }))
    const resolve = vi.fn<(r: PermissionResult) => void>()
    responderCartao2dev(ponte, 'k1', input, resolve, { fetch: f })({ behavior: 'allow', updatedInput: { Ação: 'x' } })
    await flush()
    expect(f.mock.calls[0]![0]).toBe('http://127.0.0.1:47321/ponte/aprovar')
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({ chave: 'k1' })
    expect(resolve).toHaveBeenCalledWith({ behavior: 'allow', updatedInput: input })
  })

  it('allow mas o aprovar falha → nega', async () => {
    const resolve = vi.fn<(r: PermissionResult) => void>()
    responderCartao2dev(ponte, 'k1', input, resolve, { fetch: fetchCom(new TypeError('x')) })({ behavior: 'allow', updatedInput: input })
    await flush()
    expect(resolve).toHaveBeenCalledWith({ behavior: 'deny', message: MSG_SEM_CONEXAO })
  })

  it('deny → POST /ponte/descartar e nega com "O usuário recusou."', async () => {
    const f = fetchCom(resposta({ ok: true }))
    const resolve = vi.fn<(r: PermissionResult) => void>()
    responderCartao2dev(ponte, 'k2', input, resolve, { fetch: f })({ behavior: 'deny', message: 'Denied by user.' })
    await flush()
    expect(f.mock.calls[0]![0]).toBe('http://127.0.0.1:47321/ponte/descartar')
    expect(JSON.parse(String(f.mock.calls[0]![1]?.body))).toEqual({ chave: 'k2' })
    expect(resolve).toHaveBeenCalledWith({ behavior: 'deny', message: MSG_RECUSOU })
  })

  it('negativa por prazo/Stop mantém a mensagem e descarta; descartar com rede fora não lança', async () => {
    const resolve = vi.fn<(r: PermissionResult) => void>()
    responderCartao2dev(ponte, 'k3', input, resolve, { fetch: fetchCom(new TypeError('x')) })({
      behavior: 'deny',
      message: 'Tempo esgotado.'
    })
    await flush()
    expect(resolve).toHaveBeenCalledWith({ behavior: 'deny', message: 'Tempo esgotado.' })
  })

  it('responde uma vez só', async () => {
    const f = fetchCom(resposta({ ok: true }))
    const resolve = vi.fn<(r: PermissionResult) => void>()
    const responder = responderCartao2dev(ponte, 'k', input, resolve, { fetch: f })
    responder({ behavior: 'deny', message: 'a' })
    responder({ behavior: 'allow', updatedInput: input })
    await flush()
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(f).toHaveBeenCalledTimes(1)
  })
})
