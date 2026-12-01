import { describe, expect, it } from 'vitest'
import { brilhoIndisponivel, brilhoWmi, BrilhoDasTarefas } from './acordado'
import { brilhoDoSistema, criarBrilhoSysfs, type SysfsIo } from './brilhoLinux'

/** Um /sys/class/backlight de mentira: arquivos em memória, gravável por placa. */
function sysfs(placas: Record<string, { brightness: number; max: number; gravavel: boolean }>): SysfsIo & { escritas: string[] } {
  const escritas: string[] = []
  const placa = (file: string): string => file.split('/')[4]
  return {
    escritas,
    listar: async () => Object.keys(placas),
    ler: async (file) => {
      const p = placas[placa(file)]
      if (!p) throw new Error('ENOENT')
      return file.endsWith('max_brightness') ? `${p.max}\n` : `${p.brightness}\n`
    },
    gravavel: async (file) => placas[placa(file)]?.gravavel === true,
    gravar: async (file, valor) => {
      escritas.push(`${file}=${valor}`)
      placas[placa(file)].brightness = Number(valor)
    },
    gravarSync: (file, valor) => {
      escritas.push(`sync:${file}=${valor}`)
    }
  }
}

describe('brilho pelo sysfs (Linux)', () => {
  it('lê em 0–100 e grava convertido para a escala da placa gravável', async () => {
    const io = sysfs({ acpi_video0: { brightness: 5, max: 10, gravavel: false }, intel_backlight: { brightness: 960, max: 1200, gravavel: true } })
    const b = criarBrilhoSysfs(io, '/sys/class/backlight')
    expect(await b.ler()).toBe(80)
    expect(await b.definir(25)).toBe(true)
    expect(io.escritas).toEqual(['/sys/class/backlight/intel_backlight/brightness=300'])
    b.definirAoSair?.(80)
    expect(io.escritas.at(-1)).toBe('sync:/sys/class/backlight/intel_backlight/brightness=960')
  })

  it('sem placa gravável: ler null (indisponível) e definir false; o BrilhoDasTarefas desiste uma vez e não grava nada', async () => {
    const io = sysfs({ intel_backlight: { brightness: 500, max: 1000, gravavel: false } })
    const b = criarBrilhoSysfs(io, '/sys/class/backlight')
    expect(await b.ler()).toBeNull()
    expect(await b.definir(0)).toBe(false)
    const logs: string[] = []
    const tarefas = new BrilhoDasTarefas(b, (l) => logs.push(l))
    tarefas.atualizar(true)
    await tarefas.ocioso()
    tarefas.atualizar(false)
    tarefas.atualizar(true)
    await tarefas.ocioso()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatch(/indisponível/)
    expect(io.escritas).toEqual([])
  })

  it('max_brightness inválido é ignorado; nível fora de 0–100 é limitado', async () => {
    const io = sysfs({ a: { brightness: 1, max: 0, gravavel: true }, b: { brightness: 50, max: 100, gravavel: true } })
    const b = criarBrilhoSysfs(io, '/sys/class/backlight')
    await b.definir(150)
    await b.definir(-5)
    expect(io.escritas).toEqual(['/sys/class/backlight/b/brightness=100', '/sys/class/backlight/b/brightness=0'])
  })

  it('escolha por sistema: WMI no Windows, sysfs no Linux, indisponível no Mac', () => {
    expect(brilhoDoSistema('wmi')).toBe(brilhoWmi)
    expect(brilhoDoSistema('nenhum')).toBe(brilhoIndisponivel)
    expect(brilhoDoSistema('sysfs')).not.toBe(brilhoWmi)
  })
})
