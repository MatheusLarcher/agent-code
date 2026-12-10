import { Channels } from '../../shared/ipc'
import type { ServicoResultado } from '../../shared/servico'
import type { ModoServico } from './modoServico'
import type { AppIpcListener } from '../remote/appIpcBridge'

/**
 * Canais da tela para o modo serviço: estado, ligar (com a senha, que segue direto
 * para a plataforma e não fica em lugar nenhum), desligar e o "Sair" com o modo
 * ligado — que pode desligar o modo antes, para o vigia não reabrir o app.
 */
export interface CanaisServicoDeps {
  /** O `appIpc` (remote/appIpcBridge.ts): grava no ipcMain e repassa ao celular os canais da lista. */
  ipcMain: { handle(channel: string, listener: AppIpcListener): void }
  modo: ModoServico
  enviar: (canal: string, payload: unknown) => void
  /** Fecha o app de verdade (o mesmo caminho do fechamento normal). */
  sair: () => void
}

export function registrarCanaisServico(deps: CanaisServicoDeps): void {
  const { modo } = deps
  deps.ipcMain.handle(Channels.servicoEstado, (_e, renovar?: unknown) => modo.estado(renovar === true))
  deps.ipcMain.handle(Channels.servicoLigar, (_e, senha?: unknown) => modo.ligar(senha))
  deps.ipcMain.handle(Channels.servicoDesligar, () => modo.desligar())
  deps.ipcMain.handle(Channels.servicoSair, async (_e, desligar?: unknown): Promise<ServicoResultado | null> => {
    if (desligar === true) {
      const r = await modo.desligar()
      // Sem desligar de verdade o vigia reabriria o app: fica aberto e a tela mostra o motivo.
      if (!r.ok) return r
      deps.sair()
      return r
    }
    deps.sair()
    return null
  })
  modo.onMudou((estado) => deps.enviar(Channels.servicoMudou, estado))
}
