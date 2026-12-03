// @vitest-environment node
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const fsState = vi.hoisted(() => ({ existing: new Set<string>() }))
vi.mock('node:fs', async () => {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs')
  return { ...actual, existsSync: (p: string) => fsState.existing.has(p) }
})
vi.mock('electron', () => ({ app: { getPath: (name: string) => (name === 'userData' ? '/u/agent' : '/x') } }))

const {
  alvoDoControle,
  helperCommand,
  linuxScriptCandidates,
  mensagemControleDesativado,
  mensagemControleIndisponivel,
  validarPedidoDeControle
} = await import('./helperCommand')

describe('helperCommand', () => {
  it('Linux: python3 -I <script> --state-dir <userData>/linux-control, preferindo o script instalado', () => {
    const [instalado, dev] = linuxScriptCandidates(process.resourcesPath || process.cwd(), process.cwd())
    expect(instalado).toBe(join(process.resourcesPath || process.cwd(), 'linux-control', 'agentcode_linux_control.py'))
    expect(dev).toBe(join(process.cwd(), 'src', 'main', 'linuxControl', 'helper', 'agentcode_linux_control.py'))

    fsState.existing = new Set([dev])
    expect(helperCommand('linux')).toEqual({
      command: 'python3',
      args: ['-I', dev, '--state-dir', join('/u/agent', 'linux-control')]
    })
    fsState.existing = new Set([instalado, dev])
    expect(helperCommand('linux')).toMatchObject({ args: ['-I', instalado, '--state-dir', join('/u/agent', 'linux-control')] })
  })

  it('Linux sem o script: erro claro em vez de iniciar o python sem nada', () => {
    fsState.existing = new Set()
    expect(() => helperCommand('linux')).toThrow('agentcode_linux_control.py')
  })

  it('mensagens: "Windows" só no Windows; Linux fala do computador e do KDE', () => {
    expect(alvoDoControle('win32')).toBe('Windows')
    expect(alvoDoControle('linux')).toBe('computador')
    expect(mensagemControleDesativado('win32')).toBe(
      'Controle do Windows desativado. Ative “Permitir controle do Windows” nas Configurações.'
    )
    expect(mensagemControleDesativado('linux')).not.toMatch(/Windows/)
    expect(mensagemControleIndisponivel('linux')).toMatch(/KDE Plasma/)
    expect(mensagemControleIndisponivel('linux')).not.toMatch(/Windows/)
  })

  it('validarPedidoDeControle: ligar só com suporte; desligar sempre; só booleano', () => {
    expect(() => validarPedidoDeControle({ windowsControlEnabled: true }, 'win32', undefined)).not.toThrow()
    expect(() => validarPedidoDeControle({ windowsControlEnabled: true }, 'linux', 'KDE')).not.toThrow()
    expect(() => validarPedidoDeControle({ windowsControlEnabled: true }, 'linux', 'GNOME')).toThrow(/KDE Plasma/)
    expect(() => validarPedidoDeControle({ windowsControlEnabled: true }, 'darwin', undefined)).toThrow(/indisponível|apenas no Windows/)
    expect(() => validarPedidoDeControle({ windowsControlEnabled: false }, 'darwin', undefined)).not.toThrow()
    expect(() => validarPedidoDeControle({}, 'darwin', undefined)).not.toThrow()
    expect(() => validarPedidoDeControle({ windowsControlEnabled: 'sim' }, 'win32', undefined)).toThrow(TypeError)
  })
})
