import React from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { HoverTipLayer } from './components/HoverTip'
import { UiProvider } from './ui/UiProvider'
import { SuporteRemotoAvisos } from './suporte/SuporteRemotoAvisos'
import './styles.css'

// Pausa as animações com a janela fora de vista (styles.css, html[data-janela-oculta]): esquentava o Mac.
const marcarVisibilidade = (): void => {
  document.documentElement.toggleAttribute('data-janela-oculta', document.hidden)
}
document.addEventListener('visibilitychange', marcarVisibilidade)
marcarVisibilidade()

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <UiProvider>
      <App />
      {/* Suporte remoto: conectou, o cliente recusou, a sessão caiu. */}
      <SuporteRemotoAvisos />
    </UiProvider>
    {/* O tooltip do app inteiro no lugar do `title` nativo. */}
    <HoverTipLayer />
  </React.StrictMode>
)
