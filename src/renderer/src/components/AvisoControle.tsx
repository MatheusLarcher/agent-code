import { useEffect, useRef, useState } from 'react'
import { useAdminSemSenhaLigado } from '../ui/AdminLinuxSection'
import { alvoDoControleNaTela } from '../plataforma'
import './avisoControle.css'

/** Quanto tempo o aviso fica aberto depois de uma mensagem enviada. */
export const AVISO_ABERTO_MS = 6000

interface Props {
  /** Controle do Windows (ou da tela, no Linux) ligado. */
  windows: boolean
  onDesativar?: () => void
  /** Muda a cada mensagem enviada: o aviso abre e, depois de uns segundos, volta ao "!". */
  pulso: number
}

/**
 * Um único "!" no canto do chat quando o agente tem poder extra no computador
 * (controle do Windows/tela e, no Linux, administrador sem senha). Ao enviar uma
 * mensagem ele se abre com o texto e encolhe de novo; passar o mouse ou focar
 * também abre. Substitui as duas faixas largas que ocupavam o topo do chat.
 */
export function AvisoControle({ windows, onDesativar, pulso }: Props): JSX.Element | null {
  const admin = useAdminSemSenhaLigado()
  const [aberto, setAberto] = useState(false)
  const primeiro = useRef(true)

  useEffect(() => {
    if (primeiro.current) {
      primeiro.current = false
      return
    }
    setAberto(true)
    const id = setTimeout(() => setAberto(false), AVISO_ABERTO_MS)
    return () => clearTimeout(id)
  }, [pulso])

  if (!windows && !admin) return null
  const titulo = windows && admin
    ? `Controle do ${alvoDoControleNaTela()} e administrador ligados`
    : windows ? `Controle do ${alvoDoControleNaTela()} ativo` : 'Acesso de administrador ligado'
  const partes = [
    windows ? 'O agente pode ver e controlar outros aplicativos deste computador.' : '',
    admin ? 'Pode rodar comandos de administrador sem pedir sua senha. Desligue em Configurações quando não precisar.' : ''
  ].filter(Boolean)

  return (
    <div className="windows-control-banner aviso-controle-ancora">
      <div className={`aviso-controle${aberto ? ' aberto' : ''}`} role="status" aria-live="polite" tabIndex={0} aria-label={titulo}>
        <span className="aviso-controle-sinal" aria-hidden="true">!</span>
        <span className="aviso-controle-corpo">
          <span className="windows-control-banner-text">
            <strong>{titulo}</strong>
            <span>{partes.join(' ')}</span>
          </span>
          {windows && onDesativar && (
            <button className="btn windows-control-disable" type="button" onClick={onDesativar}>
              Desativar agora
            </button>
          )}
        </span>
      </div>
    </div>
  )
}
