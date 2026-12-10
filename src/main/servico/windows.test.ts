// @vitest-environment node
import { createServer, type Server } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AlvoApp } from './contrato'
import { lerValidacao, pedirAoVigia, PlataformaWindows, textoDoCodigo, type WindowsDeps } from './windows'
import { scriptInstalar, scriptRemover, VIGIA_INSTALADO_OK, VIGIA_REMOVIDO_OK } from './windowsScripts'

const SENHA = 'S3nh@-Secreta!'
const CONTA = { usuario: 'ana', dominio: 'PC-ANA', sid: 'S-1-5-21-111-222-333-1001' }
const ALVO: AlvoApp = {
  exe: 'C:\\Program Files\\Agent Code\\Agent Code.exe',
  args: [],
  cwd: 'C:\\Program Files\\Agent Code',
  ambiente: {},
  marcaTroca: 'C:\\Users\\ana\\AppData\\Roaming\\agent-code\\servico\\troca-em-andamento',
  pastasAlta: ['C:\\Program Files\\Agent Code\\resources\\postgres\\bin']
}
const ENV = { ProgramData: 'C:\\ProgramData' } as NodeJS.ProcessEnv

describe('scripts de administrador', () => {
  it('instalar grava a configuração na pasta protegida e nunca leva senha', () => {
    const s = scriptInstalar('C:\\app\\resources\\servico-vigia\\AgentCode.Vigia.exe', ALVO, CONTA, ENV)
    expect(s).toContain("'C:\\ProgramData\\AgentCode\\Vigia'")
    expect(s).toContain('/inheritance:r')
    expect(s).toContain('"usuarioSid":"S-1-5-21-111-222-333-1001"')
    expect(s).toContain('sc.exe failure')
    expect(s.trim().endsWith(`'${VIGIA_INSTALADO_OK}'`)).toBe(true)
    expect(s).not.toMatch(/senha|password/i)
  })

  it('instalar recusa SID fora do formato de conta local/domínio', () => {
    expect(() => scriptInstalar('x.exe', ALVO, { ...CONTA, sid: "S-1-5-18'; rm -r C:\\" }, ENV)).toThrow(/SID/)
  })

  it('aspas simples nos caminhos não escapam do literal do PowerShell', () => {
    const s = scriptInstalar("C:\\Users\\O'Neil\\v.exe", ALVO, CONTA, ENV)
    expect(s).toContain("$Origem = 'C:\\Users\\O''Neil\\v.exe'")
  })

  it('remover roda o limpar do vigia do app e confere o código de saída', () => {
    const s = scriptRemover('C:\\app\\AgentCode.Vigia.exe', ENV)
    expect(s).toContain("& 'C:\\app\\AgentCode.Vigia.exe' limpar $Pasta")
    expect(s).toContain('$LASTEXITCODE')
    expect(s.trim().endsWith(`'${VIGIA_REMOVIDO_OK}'`)).toBe(true)
  })
})

describe('lerValidacao', () => {
  it('conta válida', () => {
    expect(lerValidacao('log qualquer\r\n{"ok":true,"usuario":"ana","dominio":"PC","sid":"S-1-5-21-1-2-3-4"}\r\n')).toEqual({
      ok: true, usuario: 'ana', dominio: 'PC', sid: 'S-1-5-21-1-2-3-4'
    })
  })
  it('código de recusa', () => {
    expect(lerValidacao('{"ok":false,"codigo":"sem-senha"}')).toEqual({ ok: false, codigo: 'sem-senha', mensagem: undefined })
  })
  it('saída quebrada vira erro, sem exceção', () => {
    expect(lerValidacao('')).toMatchObject({ ok: false, codigo: 'erro' })
    expect(lerValidacao('{"ok":true}')).toMatchObject({ ok: false })
  })
  it('cada código tem texto de leigo', () => {
    for (const c of ['senha-errada', 'sem-senha', 'hello', 'outra-conta']) expect(textoDoCodigo(c)).not.toMatch(/vigia não conseguiu/)
    expect(textoDoCodigo('erro', 'detalhe')).toContain('detalhe')
  })
})

describe('pedirAoVigia', () => {
  let servidor: Server | null = null
  afterEach(() => new Promise<void>((r) => (servidor ? servidor.close(() => r()) : r())))

  const subir = (responder: (linha: string) => string | null): Promise<string> => {
    const caminho = `\\\\.\\pipe\\agentcode-teste-${process.pid}-${Math.random().toString(36).slice(2)}`
    servidor = createServer((s) => {
      s.setEncoding('utf8')
      let b = ''
      s.on('data', (d: string) => {
        b += d
        if (!b.includes('\n')) return
        const r = responder(b.slice(0, b.indexOf('\n')))
        if (r !== null) s.end(r)
      })
    })
    return new Promise((resolve) => servidor!.listen(caminho, () => resolve(caminho)))
  }

  it.skipIf(process.platform !== 'win32')('uma linha de ida, uma de volta', async () => {
    let recebido = ''
    const caminho = await subir((linha) => {
      recebido = linha
      return '{"ok":true,"logonAutomatico":false}\n'
    })
    const r = await pedirAoVigia({ acao: 'estado' }, 2_000, caminho)
    expect(JSON.parse(recebido)).toEqual({ acao: 'estado' })
    expect(r).toEqual({ ok: true, logonAutomatico: false })
  })

  it.skipIf(process.platform !== 'win32')('sem resposta no prazo ou resposta inválida = null', async () => {
    const mudo = await subir(() => null)
    expect(await pedirAoVigia({ acao: 'estado' }, 200, mudo)).toBeNull()
    await new Promise<void>((r) => servidor!.close(() => r()))
    const torto = await subir(() => 'não é json\n')
    expect(await pedirAoVigia({ acao: 'estado' }, 2_000, torto)).toBeNull()
  })

  it('pipe inexistente = null', async () => {
    expect(await pedirAoVigia({ acao: 'estado' }, 2_000, '\\\\.\\pipe\\agentcode-nao-existe-xyz')).toBeNull()
  })
})

function deps(over: Partial<WindowsDeps> = {}): WindowsDeps & { pedidos: Record<string, unknown>[]; scripts: string[] } {
  const pedidos: Record<string, unknown>[] = []
  const scripts: string[] = []
  let instalado = false
  const base: WindowsDeps = {
    binario: () => 'C:\\app\\AgentCode.Vigia.exe',
    validar: async () => ({ ok: true, ...CONTA }),
    admin: async (script) => {
      scripts.push(script)
      instalado = script.includes(VIGIA_INSTALADO_OK)
      return { ok: true, text: script.includes(VIGIA_INSTALADO_OK) ? VIGIA_INSTALADO_OK : VIGIA_REMOVIDO_OK }
    },
    pedir: async (p) => {
      pedidos.push(p)
      if (p.acao === 'desligar') instalado = false
      return { ok: true }
    },
    instalado: async () => instalado,
    esperar: async () => undefined
  }
  return Object.assign({ ...base, ...over }, { pedidos, scripts })
}

describe('PlataformaWindows', () => {
  it('ligar: confere a senha, instala com UMA elevação e entrega a senha só pelo canal', async () => {
    const d = deps()
    const r = await new PlataformaWindows(d).ligar(SENHA, ALVO)
    expect(r.ok).toBe(true)
    expect(d.scripts).toHaveLength(1)
    expect(d.scripts[0]).not.toContain(SENHA)
    expect(d.pedidos).toContainEqual({ acao: 'senha', senha: SENHA })
  })

  it('ligar: conta só com Windows Hello não instala nada', async () => {
    const d = deps({ validar: async () => ({ ok: false, codigo: 'hello' }) })
    const r = await new PlataformaWindows(d).ligar(SENHA, ALVO)
    expect(r).toMatchObject({ ok: false })
    expect(r.mensagem).toMatch(/Windows Hello/)
    expect(d.scripts).toHaveLength(0)
  })

  it('ligar: UAC recusado = cancelado, nada mudou', async () => {
    const d = deps({ admin: async () => ({ ok: false, text: 'O usuário recusou a confirmação do administrador.' }) })
    const r = await new PlataformaWindows(d).ligar(SENHA, ALVO)
    expect(r).toMatchObject({ ok: false, cancelado: true })
  })

  it('ligar: vigia mudo depois de instalar desfaz tudo (sem ficar ligado pela metade)', async () => {
    const desfeito = vi.fn()
    const d = deps()
    const pedir = d.pedir
    d.pedir = async (p) => {
      if (p.acao === 'estado') return null
      if (p.acao === 'desligar') desfeito()
      return pedir(p)
    }
    const r = await new PlataformaWindows(d).ligar(SENHA, ALVO)
    expect(r.ok).toBe(false)
    expect(desfeito).toHaveBeenCalled()
    expect(d.pedidos.some((p) => p.acao === 'senha')).toBe(false)
  })

  it('ligar: vigia recusa a senha → desfaz e explica', async () => {
    const d = deps()
    const pedir = d.pedir
    d.pedir = async (p) => (p.acao === 'senha' ? { ok: false, codigo: 'senha-errada' } : pedir(p))
    const r = await new PlataformaWindows(d).ligar(SENHA, ALVO)
    expect(r.ok).toBe(false)
    expect(r.mensagem).toMatch(/Senha incorreta/)
    expect(d.pedidos.some((p) => p.acao === 'desligar')).toBe(true)
  })

  it('desligar: o vigia se desfaz sozinho, sem pedir administrador', async () => {
    const d = deps()
    await new PlataformaWindows(d).ligar(SENHA, ALVO)
    d.scripts.length = 0
    const r = await new PlataformaWindows(d).desligar()
    expect(r.ok).toBe(true)
    expect(d.scripts).toHaveLength(0)
  })

  it('desligar: vigia mudo → plano B como administrador', async () => {
    const d = deps({ instalado: async () => true, pedir: async () => null })
    const r = await new PlataformaWindows(d).desligar()
    expect(r.ok).toBe(true)
    expect(d.scripts).toHaveLength(1)
    expect(d.scripts[0]).toContain('limpar')
  })

  it('sem o vigia na instalação: indisponível com explicação', async () => {
    const p = new PlataformaWindows(deps({ binario: () => null }))
    expect(await p.indisponivel()).toMatch(/não veio nesta instalação/)
  })
})
