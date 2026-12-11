import { Menu, Notification, Tray, nativeImage } from 'electron'
import type { ModoServico } from './modoServico'

/**
 * Com o modo serviço ligado o X só esconde a janela, então o app ganha um ícone
 * perto do relógio: clicar abre; "Sair…" mostra o aviso de que o vigia reabre o
 * app (e oferece desligar o modo). Desligado, o ícone some e tudo é como antes.
 */
export interface BandejaDeps {
  icone: string
  abrir: () => void
  pedirSair: () => void
}

export function controlarBandeja(modo: ModoServico, deps: BandejaDeps): () => void {
  let tray: Tray | null = null

  const criar = (): void => {
    if (tray) return
    try {
      tray = new Tray(nativeImage.createFromPath(deps.icone))
      tray.setToolTip('Agent Code — modo serviço ligado')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Abrir o Agent Code', click: deps.abrir },
          { type: 'separator' },
          { label: 'Sair…', click: deps.pedirSair }
        ])
      )
      tray.on('click', deps.abrir)
    } catch (error) {
      console.warn('[servico] ícone da bandeja não criado:', error)
      tray = null
    }
  }

  const destruir = (): void => {
    tray?.destroy()
    tray = null
  }

  const ajustar = (): void => (modo.ligado() ? criar() : destruir())
  const parar = modo.onMudou(ajustar)
  ajustar()
  return () => {
    parar()
    destruir()
  }
}

let avisado = false

/** Na primeira vez que o X esconde a janela: um aviso do Windows de que o app segue rodando. */
export function avisarJanelaEscondida(): void {
  if (avisado || !Notification.isSupported()) return
  avisado = true
  new Notification({
    title: 'O Agent Code continua rodando',
    body: 'O modo serviço está ligado. Para abrir de novo, clique no ícone dele perto do relógio.'
  }).show()
}
