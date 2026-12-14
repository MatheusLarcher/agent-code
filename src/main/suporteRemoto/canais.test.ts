// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Channels, type AppConfig } from '../../shared/ipc'

const estado = vi.hoisted(() => ({ config: {} as Record<string, unknown> }))
vi.mock('../config', () => ({ loadConfig: () => estado.config }))

import { patchDosAjustes, patchSemSuporte, registrarCanaisDoSuporte } from './canais'
import { suporteRemoto } from './runtime'

beforeEach(() => {
  estado.config = { suporteRemotoEnabled: false, suporteRemotoTecnico: '' }
})

describe('suporte remoto: a config', () => {
  it('o `config:set` genérico não mexe em nenhum campo do suporte', () => {
    const patch = { skipPermissions: true, suporteRemotoEnabled: true, suporteRemotoTecnico: 'Mal' }
    expect(patchSemSuporte(patch)).toEqual({ skipPermissions: true })
    expect(patchSemSuporte(null)).toBeNull()
  })
})

describe('suporte remoto: validação dos ajustes', () => {
  it('o interruptor liga e desliga sem pedir mais nada', () => {
    expect(patchDosAjustes({ ativado: true })).toEqual({ ok: true, patch: { suporteRemotoEnabled: true } })
    expect(patchDosAjustes({ ativado: false })).toEqual({ ok: true, patch: { suporteRemotoEnabled: false } })
    expect(patchDosAjustes({ ativado: 'sim' })).toMatchObject({ ok: false })
  })

  it('uma chave mandada por tela antiga é ignorada, não vira config', () => {
    expect(patchDosAjustes({ chave: 'x'.repeat(30), ativado: true })).toEqual({ ok: true, patch: { suporteRemotoEnabled: true } })
    expect(patchDosAjustes({ chave: 'x'.repeat(30) })).toMatchObject({ ok: false })
  })

  it('o nome é limpo (vai à janela do cliente) e tem limite', () => {
    expect(patchDosAjustes({ tecnico: '  Ana\n\tPaula  ' })).toEqual({ ok: true, patch: { suporteRemotoTecnico: 'Ana Paula' } })
    expect(patchDosAjustes({ tecnico: 'a'.repeat(41) })).toMatchObject({ ok: false })
    expect(patchDosAjustes({ tecnico: 7 })).toMatchObject({ ok: false })
  })

  it('pedido vazio, lista ou texto não vira patch', () => {
    for (const bruto of [{}, [], 'x', null, undefined]) expect(patchDosAjustes(bruto)).toMatchObject({ ok: false })
  })
})

describe('suporte remoto: canais da tela', () => {
  function canais(): {
    chamar: (canal: string, ...args: unknown[]) => Promise<unknown>
    enviados: Array<[string, unknown]>
    salvos: Array<Partial<AppConfig>>
    controle: ReturnType<typeof registrarCanaisDoSuporte>
  } {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const enviados: Array<[string, unknown]> = []
    const salvos: Array<Partial<AppConfig>> = []
    const controle = registrarCanaisDoSuporte({
      ipcMain: { handle: (canal: string, fn: (...args: unknown[]) => unknown) => void handlers.set(canal, fn) } as never,
      enviar: (canal, dados) => enviados.push([canal, dados]),
      salvar: async (patch) => {
        salvos.push(patch)
        Object.assign(estado.config, patch)
      },
      carregar: async () => undefined
    })
    return { chamar: async (canal, ...args) => handlers.get(canal)?.({}, ...args), enviados, salvos, controle }
  }

  it('os ajustes vão à tela: interruptor e nome', async () => {
    estado.config = { suporteRemotoEnabled: true, suporteRemotoTecnico: 'Ana' }
    const { chamar } = canais()
    expect(await chamar(Channels.suporteAjustes)).toEqual({ ativado: true, tecnico: 'Ana' })
  })

  it('salvar valida, grava e avisa a tela; ligar não exige chave', async () => {
    const { chamar, enviados, salvos } = canais()
    expect(await chamar(Channels.suporteSalvarAjustes, { ativado: 'sim' })).toMatchObject({ ok: false })
    expect(salvos).toHaveLength(0)

    const resposta = await chamar(Channels.suporteSalvarAjustes, { tecnico: 'Ana', ativado: true })
    expect(resposta).toEqual({ ok: true, ajustes: { ativado: true, tecnico: 'Ana' } })
    expect(salvos).toEqual([{ suporteRemotoTecnico: 'Ana', suporteRemotoEnabled: true }])
    const aviso = enviados.find(([canal]) => canal === Channels.suporteAjustesMudou)
    expect(aviso?.[1]).toEqual({ ativado: true, tecnico: 'Ana' })
  })

  it('conectar recusa entrada malformada antes de chegar ao serviço', async () => {
    estado.config = { suporteRemotoEnabled: true, suporteRemotoTecnico: 'Ana' }
    const { chamar } = canais()
    for (const [conversa, codigo] of [[null, '482917305'], ['conv-a', 482917305], ['', '482917305'], ['conv-a', 'x'.repeat(41)]]) {
      expect(await chamar(Channels.suporteConectar, conversa, codigo)).toMatchObject({ ok: false })
    }
    // Código com letras passa pela entrada mas o serviço recusa sem falar com o relay.
    expect(await chamar(Channels.suporteConectar, 'conv-a', 'abc')).toMatchObject({ ok: false, mensagem: expect.stringContaining('9 dígitos') })
    expect(suporteRemoto().status().estado).toBe('desligado')
  })

  it('renomear, remover e presença recusam entrada torta sem tocar no histórico', async () => {
    const { chamar } = canais()
    for (const [codigo, apelido] of [['12', 'Loja'], [482917305, 'Loja'], ['482917305', 7], ['48291730a', 'Loja']]) {
      expect(await chamar(Channels.suporteRenomear, codigo, apelido)).toMatchObject({ ok: false })
    }
    expect(await chamar(Channels.suporteRenomear, '482917305', 'x'.repeat(61))).toMatchObject({ ok: false, mensagem: expect.stringContaining('60') })
    expect(await chamar(Channels.suporteRemover, '../etc')).toMatchObject({ ok: false })
    // Suporte desligado: presença nem consulta o relay.
    expect(await chamar(Channels.suportePresenca)).toEqual([])
  })

  it('o estado vai à tela sem token', async () => {
    const { chamar } = canais()
    const status = await chamar(Channels.suporteStatus)
    expect(status).toEqual({ estado: 'desligado', convId: null })
  })
})
