import { describe, expect, it } from 'vitest'
import type { SuporteCredencial } from '../../shared/suporteRemoto'
import { criarHistorico, type HistoricoDeMaquinas } from './historico'
import { RegistroDeChamadas } from './registro'
import { ate, relayFalso, type RelayFalso } from './relayFalso.testkit'
import { SEM_PERGUNTAR_INDISPONIVEL, SuporteRemotoServico } from './servico'
import { acoesDoSuporte } from './servidor'
import { SuporteSessoes } from './sessoes'

const BASE = 'http://127.0.0.1:1'
const CREDENCIAL: SuporteCredencial = { id: 'idDoTecnico0000001', segredo: 'S'.repeat(43) }

function montar(opcoes: { credencial?: SuporteCredencial | null } = {}): {
  servico: SuporteRemotoServico
  relay: RelayFalso
  historico: HistoricoDeMaquinas
  linhasDoRegistro: string[]
} {
  const relay = relayFalso()
  const dados = new Map<string, string>()
  const historico = criarHistorico({ read: async (k) => dados.get(k) ?? null, write: async (k, v) => void dados.set(k, v) })
  const linhasDoRegistro: string[] = []
  const servico = new SuporteRemotoServico({
    ajustes: () => ({ ativado: true, tecnico: 'Ana' }),
    base: () => BASE,
    fetchImpl: relay.fetchImpl,
    registro: new RegistroDeChamadas(() => null, () => 1_000),
    historico,
    credencial: async () => (opcoes.credencial === undefined ? CREDENCIAL : opcoes.credencial),
    pcTecnico: () => 'NOTE-DA-ANA\n',
    aguardandoAposMs: 20,
    mortoMs: 5_000
  })
  servico.onChange((status) => linhasDoRegistro.push(JSON.stringify(status)))
  return { servico, relay, historico, linhasDoRegistro }
}

describe('suporte remoto: histórico, credencial e confiança no Agent Code', () => {
  it('parear leva o PC e a credencial; a conexão entra no histórico; o segredo não vai ao status', async () => {
    const { servico, relay, historico, linhasDoRegistro } = montar()
    expect(await servico.conectar('conv-a', '482 917 305')).toMatchObject({ ok: true })
    expect(relay.pedidos[0].corpo).toEqual({ codigo: '482917305', tecnico: 'Ana', pcTecnico: 'NOTE-DA-ANA', credencial: CREDENCIAL })
    expect(servico.status()).toMatchObject({ estado: 'conectado', codigo: '482917305', confiavel: false })
    expect(await historico.listar()).toEqual([expect.objectContaining({ codigo: '482917305', pc: 'PC-DO-CLIENTE', sistema: 'windows 11', confiavel: false })])
    // Nada que vai à tela leva o segredo nem o id da credencial.
    for (const linha of [...linhasDoRegistro, JSON.stringify(servico.status())]) {
      expect(linha).not.toContain(CREDENCIAL.segredo)
      expect(linha).not.toContain(CREDENCIAL.id)
    }
    await servico.desconectar()
    expect(servico.status()).toEqual({ estado: 'desligado', convId: null })
  })

  it('o evento `confianca` liga e desliga o "sem perguntar" no status e no histórico', async () => {
    const { servico, relay, historico } = montar()
    await servico.conectar('conv-a', '482917305')
    await ate(() => relay.ouvindo())
    relay.emitir({ evento: 'confianca', confianca: { estado: 'ligada', recursos: ['tela', 'comandos', 'arquivos'], pc: 'NOTE-DA-ANA' } })
    await ate(() => servico.status().confiavel === true)
    // A gravação entrou na fila do histórico antes desta leitura.
    expect((await historico.listar())[0]).toMatchObject({ confiavel: true, recursos: ['tela', 'comandos', 'arquivos'] })

    relay.emitir({ evento: 'confianca', confianca: { estado: 'desligada', recursos: [], pc: 'NOTE-DA-ANA' } })
    await ate(() => servico.status().confiavel === false)
    expect((await historico.listar())[0]).toMatchObject({ confiavel: false, recursos: [] })
    await servico.desconectar()
  })

  it('reconectar numa máquina confiável já mostra o selo; evento `confianca` torto é ignorado', async () => {
    const { servico, relay, historico } = montar()
    await historico.registrarConexao({ codigo: '482917305', pc: 'PC-DO-CLIENTE', sistema: 'windows 11' })
    await historico.atualizarConfianca('482917305', true, ['tela'])
    await servico.conectar('conv-a', '482917305')
    expect(servico.status().confiavel).toBe(true)
    await ate(() => relay.ouvindo())
    relay.emitir({ evento: 'confianca' } as never)
    relay.emitir({ evento: 'recurso', recurso: 'chrome', estado: 'ligado' })
    await ate(() => servico.status().recursos?.chrome === 'ligado')
    expect(servico.status().confiavel).toBe(true)
    await servico.desconectar()
  })

  it('sem a proteção de segredos: conecta pedindo, sem credencial, e avisa a tela', async () => {
    const { servico, relay } = montar({ credencial: null })
    expect(await servico.conectar('conv-a', '482917305')).toMatchObject({ ok: true })
    expect(relay.pedidos[0].corpo).toEqual({ codigo: '482917305', tecnico: 'Ana', pcTecnico: 'NOTE-DA-ANA' })
    expect(servico.status().aviso).toMatchObject({ tipo: 'aviso', texto: SEM_PERGUNTAR_INDISPONIVEL })
    expect(await servico.presenca()).toEqual([])
    await servico.desconectar()
  })

  it('exe v1 e relay antigo: conecta como antes, entra no histórico e fica sem ponto de presença', async () => {
    const { servico, relay, historico } = montar()
    // Exe v1: sem `confianca`, info sem campos novos; relay antigo: sem a rota de presença (404).
    relay.parear = {
      status: 200,
      corpo: { sessao: 'sessaoDeTeste0001', token: 'tok_' + 'b'.repeat(40), info: { pc: 'PC-VELHO', sistema: 'windows', versaoSistema: '10', versao: '1.0.0', capacidades: ['tela'], admin: false } }
    }
    expect(await servico.conectar('conv-a', '111222333')).toMatchObject({ ok: true })
    expect(servico.mcpDaConversa('conv-a')).not.toBeNull()
    await historico.atualizarConfianca('111222333', true, ['tela'])
    expect(await servico.presenca()).toEqual([])
    expect((await historico.listar())[0]).toMatchObject({ codigo: '111222333', pc: 'PC-VELHO' })
    await servico.desconectar()
  })

  it('presença pergunta só pelas confiáveis e só devolve o que perguntou', async () => {
    const { servico, relay, historico } = montar()
    for (const codigo of ['111111111', '222222222', '333333333']) await historico.registrarConexao({ codigo, pc: `PC-${codigo[0]}`, sistema: 'w' })
    await historico.atualizarConfianca('111111111', true, ['tela'])
    await historico.atualizarConfianca('333333333', true, ['tela'])
    relay.presenca = { status: 200, corpo: { online: ['111111111', '222222222', '999999999'] } }
    expect(await servico.presenca()).toEqual(['111111111'])
    const pedido = relay.pedidos.find((p) => p.caminho === '/suporte/presenca')
    expect(pedido?.corpo).toEqual({ id: CREDENCIAL.id, segredo: CREDENCIAL.segredo, codigos: ['333333333', '111111111'] })
    relay.presenca = { status: 429, corpo: { erro: 'bloqueado' } }
    expect(await servico.presenca()).toEqual([])
  })

  it('o agente conecta pelo apelido da máquina do histórico', async () => {
    const { relay, historico } = montar()
    const servico = new SuporteSessoes({ ajustes: () => ({ ativado: true, tecnico: 'Ana' }), base: () => BASE, fetchImpl: relay.fetchImpl, historico })
    await historico.registrarConexao({ codigo: '482917305', pc: 'PC-DO-CLIENTE', sistema: 'windows 11' })
    await historico.renomear('482917305', 'Recepção — Dra. Ana')
    const acoes = acoesDoSuporte(servico, 'conv-a')
    const resposta = await acoes.conectar('recepcao')
    expect(resposta.isError).toBeUndefined()
    expect(relay.pedidos.find((p) => p.caminho === '/suporte/parear')?.corpo).toMatchObject({ codigo: '482917305' })
    expect(resposta.content[0].text).not.toContain(CREDENCIAL.segredo)
    await acoes.desconectar()
    expect((await acoes.conectar('farmácia')).isError).toBe(true)
  })
})
