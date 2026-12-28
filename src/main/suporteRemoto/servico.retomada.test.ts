import { describe, expect, it } from 'vitest'
import { SESSAO_DE_TESTE, TOKEN_DE_TESTE, ate, relayFalso } from './relayFalso.testkit'
import { RETOMADA_PERDIDA, SuporteRemotoServico } from './servico'
import { SESSAO_GUARDADA_KEY, guardaDasSessoes, type GuardaDaSessao } from './sessaoGuardada'

const BASE = 'http://127.0.0.1:1'

/** "Disco" e cifra falsos: a cifra só embrulha em base64, o bastante para ver que nada vai em claro. */
function disco(cifraDisponivel = true): { guarda: GuardaDaSessao; kv: Map<string, string> } {
  const kv = new Map<string, string>()
  const todas = guardaDasSessoes({
    read: async (k) => kv.get(k) ?? null,
    write: async (k, v) => void kv.set(k, v),
    codec: {
      available: () => cifraDisponivel,
      encrypt: (t) => Buffer.from(`CIFRADO:${t}`).toString('base64'),
      decrypt: (b) => {
        const t = Buffer.from(b, 'base64').toString()
        if (!t.startsWith('CIFRADO:')) throw new Error('indecifrável')
        return t.slice('CIFRADO:'.length)
      }
    }
  })
  // Este arquivo testa uma sessão só; as várias, em sessoes.test.ts.
  const guarda: GuardaDaSessao = { ler: async () => (await todas.ler())[0] ?? null, guardar: (s) => todas.guardar(s ? [s] : []) }
  return { guarda, kv }
}

function servicoCom(guarda: GuardaDaSessao, ativado = true): { servico: SuporteRemotoServico; relay: ReturnType<typeof relayFalso> } {
  const relay = relayFalso()
  const servico = new SuporteRemotoServico({
    ajustes: () => ({ ativado, tecnico: 'Ana' }),
    base: () => BASE,
    fetchImpl: relay.fetchImpl,
    mortoMs: 5_000,
    sessaoGuardada: guarda
  })
  return { servico, relay }
}

describe('suporte remoto: a sessão sobrevive ao reinício do app', () => {
  it('conectar guarda a sessão cifrada; mudar de conversa atualiza; encerrar apaga', async () => {
    const { guarda, kv } = disco()
    const { servico } = servicoCom(guarda)
    await servico.conectar('conv-a', '482917305')
    await ate(() => Boolean(kv.get(SESSAO_GUARDADA_KEY)))
    expect(kv.get(SESSAO_GUARDADA_KEY)).not.toContain(TOKEN_DE_TESTE)
    expect(await guarda.ler()).toMatchObject({ base: BASE, sessao: SESSAO_DE_TESTE, token: TOKEN_DE_TESTE, codigo: '482917305', convId: 'conv-a' })

    await servico.conectar('conv-b', '482917305')
    expect((await guarda.ler())?.convId).toBe('conv-b')

    await servico.desconectar()
    expect(await guarda.ler()).toBeNull()
  })

  it('depois do reinício, volta para a mesma conversa sem parear de novo (o cliente não é perguntado)', async () => {
    const { guarda } = disco()
    const antes = servicoCom(guarda)
    await antes.servico.conectar('conv-a', '482917305')
    await ate(() => antes.relay.ouvindo())
    // O app fecha: nada é encerrado no relay.
    expect(antes.relay.pedidos.some((p) => p.caminho.startsWith('/suporte/encerrar/'))).toBe(false)

    const depois = servicoCom(guarda)
    const aplicadas: string[] = []
    depois.servico.registrarConversa('conv-a', async () => void aplicadas.push('conv-a'))
    expect(await depois.servico.retomar()).toBe(true)
    await ate(() => depois.servico.status().estado === 'conectado')
    expect(depois.servico.status()).toMatchObject({ estado: 'conectado', convId: 'conv-a', codigo: '482917305', pc: 'PC-DO-CLIENTE' })
    expect(depois.servico.mcpDaConversa('conv-a')?.headers).toEqual({ Authorization: `Bearer ${TOKEN_DE_TESTE}` })
    expect(depois.relay.pedidos.some((p) => p.caminho === '/suporte/parear')).toBe(false)
    expect(depois.relay.pedidos.find((p) => p.caminho.startsWith('/suporte/eventos/'))?.autorizacao).toBe(`Bearer ${TOKEN_DE_TESTE}`)
    await ate(() => aplicadas.length === 1)
    // Retomar de novo com a sessão de pé não faz nada.
    expect(await depois.servico.retomar()).toBe(false)
    await depois.servico.desconectar()
  })

  it('a sessão acabou no relay enquanto o app estava fechado: vira "caiu" com aviso e dá para conectar de novo', async () => {
    const { guarda } = disco()
    await servicoCom(guarda).servico.conectar('conv-a', '482917305')

    const depois = servicoCom(guarda)
    depois.relay.perderSessao()
    expect(await depois.servico.retomar()).toBe(true)
    await ate(() => depois.servico.status().estado === 'caiu')
    expect(depois.servico.status()).toMatchObject({ convId: 'conv-a', aviso: { tipo: 'caiu', texto: RETOMADA_PERDIDA } })
    expect(depois.servico.mcpDaConversa('conv-a')).toBeNull()
    // A leitura passa pela mesma fila da gravação: vem depois do apagar.
    expect(await guarda.ler()).toBeNull()

    expect(await depois.servico.conectar('conv-a', '482917305')).toMatchObject({ ok: true })
    await depois.servico.desconectar()
  })

  it('suporte desligado enquanto o app estava fechado: não retoma, libera o cliente e apaga', async () => {
    const { guarda } = disco()
    await servicoCom(guarda).servico.conectar('conv-a', '482917305')

    const depois = servicoCom(guarda, false)
    expect(await depois.servico.retomar()).toBe(false)
    expect(depois.servico.status().estado).toBe('desligado')
    await ate(() => depois.relay.pedidos.some((p) => p.caminho === `/suporte/encerrar/${SESSAO_DE_TESTE}`))
    expect(await guarda.ler()).toBeNull()
  })

  it('o formato antigo (uma sessão, sem lista) ainda volta depois da atualização', async () => {
    const { guarda, kv } = disco()
    await servicoCom(guarda).servico.conectar('conv-a', '482917305')
    const [salva] = [await guarda.ler()]
    kv.set(SESSAO_GUARDADA_KEY, JSON.stringify({ enc: Buffer.from(`CIFRADO:${JSON.stringify(salva)}`).toString('base64') }))
    expect(await guarda.ler()).toEqual(salva)
    expect(salva?.convId).toBe('conv-a')
  })

  it('sem a proteção do sistema nada é guardado; dado ilegível não vira sessão', async () => {
    const semCifra = disco(false)
    await servicoCom(semCifra.guarda).servico.conectar('conv-a', '482917305')
    expect(semCifra.kv.get(SESSAO_GUARDADA_KEY)).toBeUndefined()
    expect(await servicoCom(semCifra.guarda).servico.retomar()).toBe(false)

    const torto = disco()
    torto.kv.set(SESSAO_GUARDADA_KEY, JSON.stringify({ enc: Buffer.from('lixo').toString('base64') }))
    expect(await torto.guarda.ler()).toBeNull()
    expect(await servicoCom(torto.guarda).servico.retomar()).toBe(false)
  })
})
