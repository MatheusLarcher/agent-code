import { constants as fsConstants, writeFileSync } from 'node:fs'
import { access, readdir, readFile, writeFile } from 'node:fs/promises'
import { posix } from 'node:path'
import type { BrilhoApp } from '../../shared/platform'
import { brilhoIndisponivel, brilhoWmi, type BrilhoIo } from './acordado'

/**
 * Brilho da tela interna no Linux pelo sysfs (`/sys/class/backlight/<placa>`),
 * sem programa extra. A escala é a mesma do WMI (0–100). Só vale quando o
 * `brightness` é gravável pelo usuário (regra udev do sistema); sem isso `ler`
 * devolve null e o BrilhoDasTarefas registra "indisponível" uma vez e segue.
 */

export const BACKLIGHT_ROOT = '/sys/class/backlight'

export interface SysfsIo {
  listar(dir: string): Promise<string[]>
  ler(file: string): Promise<string>
  gravavel(file: string): Promise<boolean>
  gravar(file: string, valor: string): Promise<void>
  gravarSync(file: string, valor: string): void
}

const SYSFS_REAL: SysfsIo = {
  listar: (dir) => readdir(dir),
  ler: (file) => readFile(file, 'utf8'),
  gravavel: (file) => access(file, fsConstants.W_OK).then(() => true, () => false),
  gravar: (file, valor) => writeFile(file, valor),
  gravarSync: (file, valor) => writeFileSync(file, valor)
}

interface Placa {
  brightness: string
  max: number
}

/** A primeira placa com `max_brightness` válido e `brightness` gravável; null se nenhuma. */
async function acharPlaca(io: SysfsIo, raiz: string): Promise<Placa | null> {
  const nomes = (await io.listar(raiz).catch(() => [] as string[])).sort()
  for (const nome of nomes) {
    if (nome.includes('/') || nome.startsWith('.')) continue
    const dir = posix.join(raiz, nome)
    const max = Number((await io.ler(posix.join(dir, 'max_brightness')).catch(() => '')).trim())
    const brightness = posix.join(dir, 'brightness')
    if (!Number.isFinite(max) || max <= 0) continue
    if (await io.gravavel(brightness)) return { brightness, max }
  }
  return null
}

const paraNivel = (bruto: number, max: number): number => Math.round((bruto / max) * 100)
const paraBruto = (nivel: number, max: number): string => String(Math.round((Math.min(100, Math.max(0, nivel)) / 100) * max))

/** O leitor de brilho do sistema (capacidade `brilhoTela` de main/platform). */
export function brilhoDoSistema(mecanismo: BrilhoApp): BrilhoIo {
  if (mecanismo === 'wmi') return brilhoWmi
  if (mecanismo === 'sysfs') return criarBrilhoSysfs()
  return brilhoIndisponivel
}

export function criarBrilhoSysfs(io: SysfsIo = SYSFS_REAL, raiz = BACKLIGHT_ROOT): BrilhoIo {
  let placa: Placa | null | undefined
  const obter = async (): Promise<Placa | null> => {
    if (placa === undefined) placa = await acharPlaca(io, raiz)
    return placa
  }
  return {
    async ler() {
      const p = await obter()
      if (!p) return null
      const bruto = Number((await io.ler(p.brightness).catch(() => '')).trim())
      return Number.isFinite(bruto) && bruto >= 0 ? paraNivel(bruto, p.max) : null
    },
    async definir(nivel) {
      const p = await obter()
      if (!p) return false
      return io.gravar(p.brightness, paraBruto(nivel, p.max)).then(() => true, () => false)
    },
    definirAoSair(nivel) {
      // Só restaura se a placa já foi achada (o escurecimento passou por ela).
      if (!placa) return
      try {
        io.gravarSync(placa.brightness, paraBruto(nivel, placa.max))
      } catch {
        // sem permissão: o brilho fica como está
      }
    }
  }
}
