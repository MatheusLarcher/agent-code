// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Channels } from '../../shared/ipc'
import type { AlvoApp, PlataformaServico, ResultadoPlataforma, SituacaoVigia } from './contrato'
import { decidirFechamento, ModoServico, SERVICO_NAO_WINDOWS } from './modoServico'
import { registrarCanaisServico } from './canais'
import { alvoDoApp } from './sistema'

const pastas: string[] = []
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true })
})

function pasta(): string {
  const p = mkdtempSync(join(tmpdir(), 'ac-servico-'))
  pastas.push(p)
  return p
}

/** Plataforma simulada: lembra o que foi pedido e responde o que o teste mandar. */
function simulada(inicio: Partial<SituacaoVigia> = {}, sistema: 'windows' | 'linux' = 'windows') {
  const sit: SituacaoVigia = { instalado: false, rodando: false, ...inicio }
  const chamadas: string[] = []
  let proximo: ResultadoPlataforma | null = null
  const p: PlataformaServico = {
    sistema,
    indisponivel: async () => null,
    situacao: async () => ({ ...sit }),
    ligar: async (senha, alvo) => {
      chamadas.push(`ligar:${senha}:${alvo.exe}`)
      const r = proximo ?? { ok: true, mensagem: 'ligado' }
      proximo = null
      if (r.ok) Object.assign(sit, { instalado: true, rodando: true })
      return r
    },
    desligar: async () => {
      chamadas.push('desligar')
      const r = proximo ?? { ok: true, mensagem: 'desligado' }
      proximo = null
      if (r.ok) Object.assign(sit, { instalado: false, rodando: false })
      return r
    }
  }
  return { p, sit, chamadas, responder: (r: ResultadoPlataforma) => (proximo = r) }
}

const alvo: AlvoApp = { exe: 'C:\\App\\Agent Code.exe', args: [], cwd: 'C:\\App', ambiente: {}, marcaTroca: 'x', pastasAlta: [] }

describe('modo serviço: núcleo', () => {
  it('nasce desligado: fechar a janela fecha o app, como hoje', async () => {
    const s = simulada()
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    expect(modo.ligado()).toBe(false)
    expect((await modo.iniciar()).situacao).toBe('desligado')
    expect(decidirFechamento(modo.ligado(), false)).toBe('fechar')
  })

  it('ligar entrega a senha à plataforma, grava o estado e o X passa a esconder', async () => {
    const dir = pasta()
    const s = simulada()
    const modo = new ModoServico({ pasta: dir, plataforma: s.p, alvo: () => alvo })
    const mudou = vi.fn()
    modo.onMudou(mudou)
    const r = await modo.ligar('segredo')
    expect(r).toMatchObject({ ok: true, estado: { situacao: 'ligado' } })
    expect(s.chamadas).toEqual(['ligar:segredo:C:\\App\\Agent Code.exe'])
    expect(modo.ligado()).toBe(true)
    expect(mudou).toHaveBeenCalledWith({ situacao: 'ligado', sistema: 'windows' })
    expect(decidirFechamento(modo.ligado(), false)).toBe('esconder')
    // "Sair" e atualização (quitRequested) fecham de verdade mesmo ligado.
    expect(decidirFechamento(modo.ligado(), true)).toBe('fechar')
    // A senha não vai para o arquivo de estado.
    expect(readFileSync(join(dir, 'estado.json'), 'utf8')).not.toContain('segredo')
    // O boot seguinte já nasce ligado (antes de conferir o vigia).
    expect(new ModoServico({ pasta: dir, plataforma: s.p, alvo: () => alvo }).ligado()).toBe(true)
  })

  it('senha vazia ou enorme nem chega à plataforma', async () => {
    const s = simulada()
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    expect((await modo.ligar('')).ok).toBe(false)
    expect((await modo.ligar('x'.repeat(300))).ok).toBe(false)
    expect((await modo.ligar(42)).ok).toBe(false)
    expect(s.chamadas).toEqual([])
  })

  it('UAC recusado: volta desligado e avisa sem erro', async () => {
    const s = simulada()
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    s.responder({ ok: false, cancelado: true, mensagem: 'Confirmação de administrador recusada. Nada mudou.' })
    const r = await modo.ligar('segredo')
    expect(r).toMatchObject({ ok: false, cancelado: true, estado: { situacao: 'desligado' } })
    expect(modo.ligado()).toBe(false)
  })

  it('desligar desfaz: estado apagado, X volta a fechar', async () => {
    const dir = pasta()
    const s = simulada()
    const modo = new ModoServico({ pasta: dir, plataforma: s.p, alvo: () => alvo })
    await modo.ligar('segredo')
    const r = await modo.desligar()
    expect(r).toMatchObject({ ok: true, estado: { situacao: 'desligado' } })
    expect(s.chamadas).toEqual(['ligar:segredo:C:\\App\\Agent Code.exe', 'desligar'])
    expect(existsSync(join(dir, 'estado.json'))).toBe(false)
    expect(decidirFechamento(modo.ligado(), false)).toBe('fechar')
  })

  it('desligar que falha mantém ligado (o vigia ainda está lá)', async () => {
    const s = simulada()
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    await modo.ligar('segredo')
    s.responder({ ok: false, mensagem: 'não deu' })
    expect((await modo.desligar()).ok).toBe(false)
    expect(modo.ligado()).toBe(true)
  })

  it('checagem depois de reiniciar: vigia parado ou removido por fora vira "quebrado"', async () => {
    const dir = pasta()
    writeFileSync(join(dir, 'estado.json'), JSON.stringify({ ligado: true }))
    const parado = simulada({ instalado: true, rodando: false })
    const a = new ModoServico({ pasta: dir, plataforma: parado.p, alvo: () => alvo })
    expect((await a.iniciar()).situacao).toBe('quebrado')
    expect(a.ligado()).toBe(true)
    const sumiu = simulada()
    const b = new ModoServico({ pasta: dir, plataforma: sumiu.p, alvo: () => alvo })
    const e = await b.iniciar()
    expect(e.situacao).toBe('quebrado')
    expect(e.motivo).toMatch(/removido/)
    // Sem vigia, o X não esconde: ninguém reabriria o app.
    expect(b.ligado()).toBe(false)
  })

  it('a abertura apaga a marca de troca de versão; marcarTroca grava a hora', async () => {
    const dir = pasta()
    const modo = new ModoServico({ pasta: dir, plataforma: simulada().p, alvo: () => alvo, now: () => 1234 })
    modo.marcarTroca()
    expect(readFileSync(modo.marcaTroca, 'utf8')).toBe('1234')
    await modo.iniciar()
    expect(existsSync(modo.marcaTroca)).toBe(false)
  })

  it('sem plataforma (fora do Windows): indisponível e nada liga', async () => {
    const modo = new ModoServico({ pasta: pasta(), plataforma: null, alvo: () => alvo })
    expect(await modo.estado(true)).toEqual({ situacao: 'indisponivel', motivo: SERVICO_NAO_WINDOWS })
    expect((await modo.ligar('x')).ok).toBe(false)
  })

  it('dois pedidos ao mesmo tempo: o segundo é recusado', async () => {
    const s = simulada()
    let soltar!: () => void
    s.p.ligar = () => new Promise((r) => (soltar = () => r({ ok: true, mensagem: 'ok' })))
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    const primeiro = modo.ligar('a')
    expect((await modo.desligar()).mensagem).toMatch(/em andamento/)
    soltar()
    expect((await primeiro).ok).toBe(true)
  })

  it('Linux: liga sem a senha da conta, e o pedido de reabrir da plataforma chega ao app', async () => {
    const s = simulada({}, 'linux')
    const reabrir = vi.fn()
    s.responder({ ok: true, mensagem: 'ligado', reabrir: true })
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo, reabrir })
    const r = await modo.ligar('')
    expect(r).toMatchObject({ ok: true, estado: { situacao: 'ligado', sistema: 'linux' } })
    expect(s.chamadas).toEqual([`ligar::${alvo.exe}`])
    expect(reabrir).toHaveBeenCalledTimes(1)
    // No Windows a senha continua obrigatória.
    expect((await new ModoServico({ pasta: pasta(), plataforma: simulada().p, alvo: () => alvo }).ligar('')).ok).toBe(false)
  })

  it('depois de reiniciar: o aviso da plataforma aparece e fica mesmo com a tela conferindo de novo', async () => {
    const s = simulada({ instalado: true, rodando: true }, 'linux')
    s.p.avisoDoReinicio = async () => 'o login automático não funcionou'
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    expect(await modo.iniciar()).toEqual({ situacao: 'ligado', sistema: 'linux', aviso: 'o login automático não funcionou' })
    expect((await modo.estado(true)).aviso).toBe('o login automático não funcionou')
    // Desligado não confere o reinício.
    const d = simulada({}, 'linux')
    d.p.avisoDoReinicio = vi.fn(async () => 'x')
    await new ModoServico({ pasta: pasta(), plataforma: d.p, alvo: () => alvo }).iniciar()
    expect(d.p.avisoDoReinicio).not.toHaveBeenCalled()
  })
})

describe('modo serviço: canais e o Sair', () => {
  function montar(s = simulada()) {
    const handlers = new Map<string, (e: unknown, arg?: unknown) => unknown>()
    const enviados: [string, unknown][] = []
    const sair = vi.fn()
    const modo = new ModoServico({ pasta: pasta(), plataforma: s.p, alvo: () => alvo })
    registrarCanaisServico({
      ipcMain: { handle: (c: string, h: (e: unknown, arg?: unknown) => unknown) => void handlers.set(c, h) } as never,
      modo,
      enviar: (c, p) => enviados.push([c, p]),
      sair
    })
    const chamar = (c: string, arg?: unknown): Promise<unknown> => Promise.resolve(handlers.get(c)!({}, arg))
    return { s, modo, enviados, sair, chamar }
  }

  it('ligar pelo canal avisa a tela da mudança', async () => {
    const m = montar()
    await m.chamar(Channels.servicoLigar, 'segredo')
    expect(m.enviados).toContainEqual([Channels.servicoMudou, { situacao: 'ligado', sistema: 'windows' }])
  })

  it('"Fechar assim mesmo" só fecha (o vigia reabre)', async () => {
    const m = montar()
    await m.chamar(Channels.servicoLigar, 'segredo')
    expect(await m.chamar(Channels.servicoSair, false)).toBeNull()
    expect(m.sair).toHaveBeenCalledOnce()
    expect(m.modo.ligado()).toBe(true)
  })

  it('"Desligar o modo e fechar": desliga antes; se não desligar, não fecha', async () => {
    const m = montar()
    await m.chamar(Channels.servicoLigar, 'segredo')
    m.s.responder({ ok: false, mensagem: 'vigia mudo' })
    expect(await m.chamar(Channels.servicoSair, true)).toMatchObject({ ok: false })
    expect(m.sair).not.toHaveBeenCalled()
    expect(await m.chamar(Channels.servicoSair, true)).toMatchObject({ ok: true })
    expect(m.sair).toHaveBeenCalledOnce()
    expect(m.modo.ligado()).toBe(false)
  })
})

describe('modo serviço: como o vigia reabre o app', () => {
  it('instalado: o próprio executável, sem argumentos extras', () => {
    const a = alvoDoApp({
      empacotado: true,
      execPath: 'C:\\Programas\\Agent Code\\Agent Code.exe',
      appPath: 'ignorado',
      marcaTroca: 'm',
      postgresBin: 'C:\\Programas\\Agent Code\\resources\\postgres\\bin',
      env: { AGENT_CODE_DEV_DATA_DIR: 'não vale instalado' }
    })
    expect(a).toEqual({
      exe: 'C:\\Programas\\Agent Code\\Agent Code.exe',
      args: [],
      cwd: 'C:\\Programas\\Agent Code',
      ambiente: {},
      marcaTroca: 'm',
      pastasAlta: ['C:\\Programas\\Agent Code\\resources\\postgres']
    })
  })

  it('desenvolvimento (só teste): electron com a pasta do app e a pasta de dados isolada', () => {
    const a = alvoDoApp({ empacotado: false, execPath: 'E:\\electron.exe', appPath: 'C:\\GitHub\\agent-code', marcaTroca: 'm', postgresBin: null, env: { AGENT_CODE_DEV_DATA_DIR: 'C:\\iso\\data' } })
    expect(a.args).toEqual(['C:\\GitHub\\agent-code'])
    expect(a.ambiente).toEqual({ AGENT_CODE_DEV_DATA_DIR: 'C:\\iso\\data' })
    expect(a.pastasAlta).toEqual([])
  })
})
