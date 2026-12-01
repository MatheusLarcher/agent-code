import type { IpcMain } from 'electron'
import { Channels } from '../../shared/ipc'
import { LINUX_SISTEMA_PADRAO, type EstadoAdminSemSenha, type LinuxSistemaEstado, type ResultadoAdminSemSenha } from '../../shared/linuxSistema'
import { definirAdminSemSenha, lerAdminSemSenha, type LinuxAdminDeps } from './adminRunLinux'

/**
 * Canais da tela para o sistema Linux: o estado do acesso de administrador sem
 * senha (lido do polkit; guardado até alguém pedir para reler) e o chaveiro. Fora
 * do Linux respondem "indisponível" sem chamar nada. Um pedido de ligar/desligar
 * por vez: dois diálogos de senha ao mesmo tempo só confundem.
 */

export interface CanaisLinuxDeps {
  ipcMain: Pick<IpcMain, 'handle'>
  linux: boolean
  admin: () => LinuxAdminDeps
  /** O chaveiro não cifra de verdade (`basic_text`). */
  chaveiroSemCifra: () => boolean
  enviar: (canal: string, estado: LinuxSistemaEstado) => void
}

export function registrarCanaisLinux(deps: CanaisLinuxDeps): void {
  let cache: EstadoAdminSemSenha | null = null
  let ocupado = false

  const chaveiro = (): boolean => {
    try {
      return deps.chaveiroSemCifra()
    } catch {
      return false
    }
  }

  const estado = async (renovar: boolean): Promise<LinuxSistemaEstado> => {
    if (!deps.linux) return LINUX_SISTEMA_PADRAO
    if (renovar || cache === null) cache = await lerAdminSemSenha(deps.admin()).catch((): EstadoAdminSemSenha => 'indisponivel')
    return { adminSemSenha: cache, chaveiroSemCifra: chaveiro() }
  }

  deps.ipcMain.handle(Channels.linuxSistemaEstado, (_e, renovar?: unknown) => estado(renovar === true))

  deps.ipcMain.handle(Channels.linuxAdminSemSenhaDefinir, async (_e, ligar?: unknown): Promise<ResultadoAdminSemSenha> => {
    if (typeof ligar !== 'boolean') return { ok: false, estado: cache ?? 'indisponivel', mensagem: 'Pedido inválido.' }
    if (!deps.linux) return { ok: false, estado: 'indisponivel', mensagem: 'Disponível só no Linux.' }
    if (ocupado) return { ok: false, estado: cache ?? 'indisponivel', mensagem: 'Já há um pedido de senha aberto. Termine ele primeiro.' }
    ocupado = true
    try {
      const r = await definirAdminSemSenha(ligar, deps.admin()).catch(
        (error: unknown): ResultadoAdminSemSenha => ({ ok: false, estado: cache ?? 'indisponivel', mensagem: `Falhou: ${String(error)}` })
      )
      cache = r.estado
      deps.enviar(Channels.linuxSistemaMudou, { adminSemSenha: r.estado, chaveiroSemCifra: chaveiro() })
      return r
    } finally {
      ocupado = false
    }
  })
}
