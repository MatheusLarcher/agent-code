import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { estadoPonytail, garantirPonytail, garantirPonytailEmTudo, PONYTAIL_ID, PONYTAIL_MARKETPLACE, type RodarCli } from './ponytail'

const pastas: string[] = []
function pastaDeConta(opts: { instalado?: boolean; settings?: unknown; instaladoBruto?: string } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'ponytail-'))
  pastas.push(dir)
  if (opts.instalado || opts.instaladoBruto !== undefined) {
    mkdirSync(join(dir, 'plugins'), { recursive: true })
    writeFileSync(
      join(dir, 'plugins', 'installed_plugins.json'),
      opts.instaladoBruto ?? JSON.stringify({ version: 2, plugins: { [PONYTAIL_ID]: [{ scope: 'user' }] } })
    )
  }
  if (opts.settings !== undefined) writeFileSync(join(dir, 'settings.json'), JSON.stringify(opts.settings))
  return dir
}
afterEach(() => {
  for (const dir of pastas.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** CLI falso: grava cada chamada e responde pelo código pedido. */
function cliFalso(codes: number[] = []): { rodar: RodarCli; chamadas: { args: string[]; configDir?: string }[] } {
  const chamadas: { args: string[]; configDir?: string }[] = []
  const rodar: RodarCli = async (args, env) => {
    chamadas.push({ args, configDir: env.CLAUDE_CONFIG_DIR })
    return { code: codes[chamadas.length - 1] ?? 0, stderr: '' }
  }
  return { rodar, chamadas }
}

describe('estadoPonytail', () => {
  it('lê instalado, desligado e ausente', () => {
    expect(estadoPonytail(pastaDeConta({ instalado: true }))).toBe('instalado')
    expect(estadoPonytail(pastaDeConta({ instalado: true, settings: { enabledPlugins: { [PONYTAIL_ID]: false } } }))).toBe('desligado')
    expect(estadoPonytail(pastaDeConta())).toBe('ausente')
  })

  it('arquivo com JSON quebrado conta como ausente', () => {
    expect(estadoPonytail(pastaDeConta({ instaladoBruto: '{' }))).toBe('ausente')
  })
})

describe('garantirPonytail', () => {
  it('já instalado não chama o CLI', async () => {
    const { rodar, chamadas } = cliFalso()
    expect(await garantirPonytail(pastaDeConta({ instalado: true }), rodar)).toBe('ja-instalado')
    expect(chamadas).toHaveLength(0)
  })

  it('desligado pelo usuário não reinstala', async () => {
    const { rodar, chamadas } = cliFalso()
    const dir = pastaDeConta({ settings: { enabledPlugins: { [PONYTAIL_ID]: false } } })
    expect(await garantirPonytail(dir, rodar)).toBe('desligado')
    expect(chamadas).toHaveLength(0)
  })

  it('ausente instala com a pasta da conta: marketplace e depois o plugin', async () => {
    const { rodar, chamadas } = cliFalso()
    const dir = pastaDeConta()
    expect(await garantirPonytail(dir, rodar)).toBe('instalado')
    expect(chamadas.map((c) => c.args)).toEqual([
      ['plugin', 'marketplace', 'add', PONYTAIL_MARKETPLACE],
      ['plugin', 'install', PONYTAIL_ID]
    ])
    expect(chamadas.every((c) => c.configDir === dir)).toBe(true)
  })

  it('marketplace que já existe (add falha) não impede a instalação do plugin', async () => {
    const { rodar, chamadas } = cliFalso([1, 0])
    expect(await garantirPonytail(pastaDeConta(), rodar)).toBe('instalado')
    expect(chamadas).toHaveLength(2)
  })

  it('falha do CLI (sem internet) não lança e devolve falhou', async () => {
    const { rodar } = cliFalso([1, 1])
    expect(await garantirPonytail(pastaDeConta(), rodar)).toBe('falhou')
  })

  it('exceção ao rodar o CLI também vira falhou', async () => {
    const rodar: RodarCli = async () => {
      throw new Error('ENOENT')
    }
    expect(await garantirPonytail(pastaDeConta(), rodar)).toBe('falhou')
  })

  it('JSON quebrado conta como ausente e instala', async () => {
    const { rodar } = cliFalso()
    expect(await garantirPonytail(pastaDeConta({ instaladoBruto: '{' }), rodar)).toBe('instalado')
  })
})

describe('garantirPonytailEmTudo', () => {
  it('a mesma pasta duas vezes roda uma vez só (caixa diferente no Windows)', async () => {
    const { rodar, chamadas } = cliFalso()
    const dir = pastaDeConta()
    const outraCaixa = process.platform === 'win32' ? dir.toUpperCase() : dir
    await garantirPonytailEmTudo([dir, outraCaixa], rodar)
    expect(chamadas).toHaveLength(2) // add + install, uma pasta
  })

  it('duas chamadas ao mesmo tempo (abertura + botão) rodam o CLI uma vez só e devolvem o mesmo resultado', async () => {
    let liberar: () => void = () => undefined
    const trava = new Promise<void>((ok) => (liberar = ok))
    const chamadas: string[][] = []
    const rodar: RodarCli = async (args) => {
      chamadas.push(args)
      await trava
      return { code: 0, stderr: '' }
    }
    const dir = pastaDeConta()
    const a = garantirPonytailEmTudo([dir], rodar)
    const b = garantirPonytailEmTudo([dir], rodar)
    liberar()
    expect(await a).toEqual(['instalado'])
    expect(await b).toEqual(['instalado'])
    expect(chamadas).toHaveLength(2) // add + install, uma vez
  })

  it('depois que termina, uma chamada nova roda de novo (não fica preso ao resultado antigo)', async () => {
    const { rodar, chamadas } = cliFalso()
    const dir = pastaDeConta()
    await garantirPonytailEmTudo([dir], rodar)
    await garantirPonytailEmTudo([dir], rodar) // a pasta ainda não tem o arquivo de instalados: o CLI falso não grava
    expect(chamadas).toHaveLength(4)
  })

  it('pastas diferentes rodam em série, cada uma com a própria pasta de configuração', async () => {
    const { rodar, chamadas } = cliFalso()
    const a = pastaDeConta()
    const b = pastaDeConta()
    await garantirPonytailEmTudo([a, b], rodar)
    expect(chamadas.map((c) => c.configDir)).toEqual([a, a, b, b])
  })
})
