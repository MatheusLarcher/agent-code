import type { IpcMain } from 'electron'
import { Channels } from '../../shared/ipc'
import { garantirPonytailEmTudo, type RodarCli } from './ponytail'

/** O botão das Configurações pede a instalação ao ligar; desligar não passa por aqui (é só a config). */
export function registerPonytailIpc(ipcMain: IpcMain, deps: { pastas: () => string[]; rodar: RodarCli }): void {
  ipcMain.handle(Channels.ponytailInstalar, async () => {
    const resultados = await garantirPonytailEmTudo(deps.pastas(), deps.rodar)
    return { ok: !resultados.includes('falhou') }
  })
}
