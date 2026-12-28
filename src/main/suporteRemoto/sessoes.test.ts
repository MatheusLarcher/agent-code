import { describe, expect, it } from 'vitest'
import { ate, relayFalso, type RelayFalso } from './relayFalso.testkit'
import { acoesDoSuporte } from './servidor'
import type { GuardaDasSessoes, SessaoGuardada } from './sessaoGuardada'
import { CONVERSA_OCUPADA, SuporteSessoes } from './sessoes'

const LOJA = '482917305'
const CASA = '111222333'
const BASE = 'http://127.0.0.1:1'

/** Dois clientes no mesmo relay: cada código tem sessão, token e fluxo próprios. */
function doisClientes(): { fetchImpl: typeof fetch; loja: RelayFalso; casa: RelayFalso } {
  const cliente = (nome: string): RelayFalso => {
    const relay = relayFalso()
    relay.parear.corpo = {
      sessao: `${nome}-sessaoDeTeste`,
      token: `tok_${nome}`.padEnd(44, 'x'),
      info: { pc: `PC-${nome}`, sistema: 'windows', versaoSistema: '11', versao: '2.0.0', capacidades: ['tela'], admin: false }
    }
    return relay
  }
  const loja = cliente('LOJA')
  const casa = cliente('CASA')
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const daCasa = url.includes('CASA-sessaoDeTeste') || String(init?.body ?? '').includes(CASA)
    return (daCasa ? casa : loja).fetchImpl(url, init)
  }) as typeof fetch
  return { fetchImpl, loja, casa }
}

function montar(clientes = doisClientes(), sessoesGuardadas?: GuardaDasSessoes) {
  const ajustes = { ativado: true }
  const sessoes = new SuporteSessoes({ ajustes: () => ({ ...ajustes, tecnico: 'Ana' }), base: () => BASE, fetchImpl: clientes.fetchImpl, mortoMs: 5_000, sessoesGuardadas })
  return { ...clientes, sessoes, ajustes }
}

const urlDe = (sessoes: SuporteSessoes, convId: string): string | undefined => sessoes.mcpDaConversa(convId)?.url
const encerrou = (relay: RelayFalso): boolean => relay.pedidos.some((p) => p.caminho.startsWith('/suporte/encerrar/'))

describe('suporte remoto: vários computadores ao mesmo tempo', () => {
  it('cada conversa atende um computador, com o próprio endereço e token; encerrar um não toca no outro', async () => {
    const { sessoes, loja, casa } = montar()
    expect(await sessoes.conectar('conv-a', LOJA)).toMatchObject({ ok: true, info: { pc: 'PC-LOJA' } })
    expect(await sessoes.conectar('conv-b', CASA)).toMatchObject({ ok: true, info: { pc: 'PC-CASA' } })
    expect(sessoes.status().map((s) => [s.estado, s.pc, s.convId])).toEqual([['conectado', 'PC-LOJA', 'conv-a'], ['conectado', 'PC-CASA', 'conv-b']])
    expect(urlDe(sessoes, 'conv-a')).toContain('LOJA-sessaoDeTeste')
    expect(urlDe(sessoes, 'conv-b')).toContain('CASA-sessaoDeTeste')
    expect(sessoes.mcpDaConversa('conv-a')?.headers).not.toEqual(sessoes.mcpDaConversa('conv-b')?.headers)

    const [daLoja] = sessoes.status()
    expect(await sessoes.desconectar(daLoja.id)).toBe(true)
    expect([encerrou(loja), encerrou(casa)]).toEqual([true, false])
    expect(sessoes.mcpDaConversa('conv-a')).toBeNull()
    expect(urlDe(sessoes, 'conv-b')).toContain('CASA-sessaoDeTeste')
    expect(await sessoes.desconectar('não existe')).toBe(false)
    await sessoes.desconectar()
  })

  it('a mesma conversa não troca de computador sem encerrar; outra conversa pode dividir o mesmo', async () => {
    const { sessoes, casa, loja } = montar()
    await sessoes.conectar('conv-a', LOJA)
    expect(await sessoes.conectar('conv-a', CASA)).toEqual({ ok: false, mensagem: CONVERSA_OCUPADA })
    expect(casa.pedidos).toHaveLength(0)
    expect(await sessoes.conectar('conv-b', LOJA)).toMatchObject({ ok: true })
    expect(sessoes.status()).toHaveLength(1)
    expect(await sessoes.sair('conv-a')).toBe(true)
    expect(encerrou(loja)).toBe(false)
    expect(await sessoes.conectar('conv-a', CASA)).toMatchObject({ ok: true })
    expect(urlDe(sessoes, 'conv-a')).toContain('CASA-sessaoDeTeste')
    expect(urlDe(sessoes, 'conv-b')).toContain('LOJA-sessaoDeTeste')
    await sessoes.desconectar()
  })

  it('um cliente demorando a permitir não segura a conexão com o outro', async () => {
    const { sessoes, loja } = montar()
    loja.parear.segurar = true
    const esperando = sessoes.conectar('conv-a', LOJA)
    expect(await sessoes.conectar('conv-b', CASA)).toMatchObject({ ok: true })
    expect(sessoes.status().map((s) => s.estado)).toEqual(['conectando', 'conectado'])
    await ate(() => loja.pedidos.length === 1)
    loja.soltar()
    expect(await esperando).toMatchObject({ ok: true })
    await sessoes.desconectar()
  })

  it('uma cai: só a conversa dela perde o computador, e de lá dá para conectar em outro', async () => {
    const { sessoes, loja } = montar()
    await sessoes.conectar('conv-a', LOJA)
    await sessoes.conectar('conv-b', CASA)
    await ate(() => loja.ouvindo())
    loja.perderSessao()
    await ate(() => sessoes.statusDa('conv-a')?.estado === 'caiu')
    expect(sessoes.mcpDaConversa('conv-a')).toBeNull()
    expect(sessoes.statusDa('conv-b')?.estado).toBe('conectado')
    expect(await sessoes.conectar('conv-a', CASA)).toMatchObject({ ok: true })
    expect(sessoes.status().filter((s) => s.estado !== 'desligado')).toMatchObject([{ codigo: CASA, convIds: ['conv-b', 'conv-a'] }])
    await sessoes.desconectar()
  })

  it('o cliente encerra: o aviso fica na lista até a próxima conexão', async () => {
    const { sessoes, loja } = montar()
    await sessoes.conectar('conv-a', LOJA)
    await ate(() => loja.ouvindo())
    loja.emitir({ evento: 'encerrado', motivo: 'cliente' })
    await ate(() => sessoes.status()[0]?.estado === 'desligado')
    expect(sessoes.status()).toMatchObject([{ aviso: { tipo: 'encerrado' } }])
    expect(sessoes.statusDa('conv-a')?.aviso?.tipo).toBe('encerrado')
    await sessoes.conectar('conv-b', CASA)
    expect(sessoes.status()).toHaveLength(1)
    await sessoes.desconectar()
  })

  it('desligar em Configurações encerra todas', async () => {
    const { sessoes, ajustes, loja, casa } = montar()
    await sessoes.conectar('conv-a', LOJA)
    await sessoes.conectar('conv-b', CASA)
    ajustes.ativado = false
    await sessoes.ajustesMudaram()
    expect([encerrou(loja), encerrou(casa)]).toEqual([true, true])
    expect(sessoes.status()).toEqual([])
  })

  it('suporte_status de uma conversa não mostra os comandos rodados no cliente da outra', async () => {
    const { sessoes } = montar()
    await sessoes.conectar('conv-a', LOJA)
    await sessoes.conectar('conv-b', CASA)
    sessoes.registrarDecisao('conv-a', 'mcp__remoto__remoto_executar', { comando: 'dir-da-loja' }, 't1', true)
    sessoes.registrarResultado('t1', false)
    expect(acoesDoSuporte(sessoes, 'conv-a').status().content[0].text).toContain('dir-da-loja')
    expect(acoesDoSuporte(sessoes, 'conv-b').status().content[0].text).not.toContain('dir-da-loja')
    await sessoes.desconectar()
  })

  it('as duas voltam depois de reiniciar, cada uma na sua conversa; encerrar uma guarda a outra', async () => {
    let disco: SessaoGuardada[] = []
    const guarda: GuardaDasSessoes = { ler: async () => disco, guardar: async (s) => void (disco = s) }
    const clientes = doisClientes()
    const antes = montar(clientes, guarda)
    await antes.sessoes.conectar('conv-a', LOJA)
    await antes.sessoes.conectar('conv-b', CASA)
    expect(disco.map((s) => s.convId)).toEqual(['conv-a', 'conv-b'])

    const { sessoes } = montar(clientes, guarda)
    expect(await sessoes.retomar()).toBe(true)
    await ate(() => sessoes.status().every((s) => s.estado === 'conectado'))
    expect(urlDe(sessoes, 'conv-a')).toContain('LOJA-sessaoDeTeste')
    expect(urlDe(sessoes, 'conv-b')).toContain('CASA-sessaoDeTeste')
    await sessoes.sair('conv-a')
    expect(disco.map((s) => s.convId)).toEqual(['conv-b'])
    await sessoes.desconectar()
    expect(disco).toEqual([])
  })
})
