/** Raiz do app do celular: a tela da vez (parear, reconectando, outro celular, app), o leitor de QR e os avisos. */
import { useEffect } from 'react'
import { client } from './app/runtime'
import { useStore } from './core/store'
import { installBridgeApi } from './office/bridgeApi'
import { BlockedScreen, PairingScreen, PairScreen } from './pairing/ConnectScreens'
import { FilialScanner } from './pairing/FilialScanner'
import { installBackButton } from './shell/backButton'
import { Shell } from './shell/Shell'
import { Toasts } from './shell/Toasts'
import { UpdateBanner } from './update/UpdateBanner'
import { useViewport } from './shell/useViewport'

let started = false

export function App(): JSX.Element {
  const screen = useStore(client.store, (s) => s.screen)
  useViewport()
  useEffect(() => {
    // Uma vez por carga da página (o StrictMode/HMR não pode abrir duas conexões).
    if (started) return
    started = true
    installBridgeApi(client) // o window.api do Quadro/SM (e do escritório) pela ponte
    client.start()
    installBackButton() // só no APK: o voltar do Android navega em vez de fechar
  }, [])
  return (
    <div className="app">
      {screen === 'pair' && <PairScreen />}
      {screen === 'pairing' && <PairingScreen />}
      {screen === 'blocked' && <BlockedScreen />}
      {screen === 'main' && <Shell />}
      {screen === 'main' && <UpdateBanner />}
      {screen === 'boot' && <div className="boot"><span className="spinner" /></div>}
      {/* O leitor de QR de "Abrir filial" sobe por cima de qualquer tela; os avisos, por cima do leitor. */}
      <FilialScanner />
      <Toasts />
    </div>
  )
}
