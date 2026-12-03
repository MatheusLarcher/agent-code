import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import './botaoSegurar.css'

/**
 * "Segure para confirmar": só dispara `onConfirmar` depois de `duracaoMs` pressionado, por
 * mouse/toque ou teclado (Espaço ou Enter). Soltar antes cancela; não há atalho que pule a
 * espera. A barra enche pela transição CSS; com "reduzir movimento", some a barra e o texto
 * conta os segundos. O progresso é anunciado ao leitor de tela.
 */
export interface BotaoSegurarProps {
  rotulo?: string
  duracaoMs?: number
  onConfirmar: () => void
  disabled?: boolean
  autoFocus?: boolean
}

const PASSO_MS = 100

export function BotaoSegurar({ rotulo = 'Segure para confirmar', duracaoMs = 2000, onConfirmar, disabled, autoFocus }: BotaoSegurarProps): JSX.Element {
  const [segurando, setSegurando] = useState(false)
  const [restante, setRestante] = useState(duracaoMs)
  const [feito, setFeito] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const passo = useRef<ReturnType<typeof setInterval> | null>(null)
  const inicio = useRef(0)
  const confirmar = useRef(onConfirmar)
  confirmar.current = onConfirmar

  const limpar = (): void => {
    if (timer.current) clearTimeout(timer.current)
    if (passo.current) clearInterval(passo.current)
    timer.current = null
    passo.current = null
  }
  useEffect(() => limpar, [])

  const comecar = (): void => {
    if (disabled || feito || timer.current) return
    inicio.current = Date.now()
    setSegurando(true)
    setRestante(duracaoMs)
    passo.current = setInterval(() => setRestante(Math.max(0, duracaoMs - (Date.now() - inicio.current))), PASSO_MS)
    timer.current = setTimeout(() => {
      limpar()
      setSegurando(false)
      setFeito(true)
      confirmar.current()
    }, duracaoMs)
  }
  const soltar = (): void => {
    if (!timer.current) return
    limpar()
    setSegurando(false)
    setRestante(duracaoMs)
  }

  const teclaDesce = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    if (!e.repeat) comecar()
  }
  const teclaSobe = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return
    e.preventDefault()
    soltar()
  }
  const desce = (e: PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    comecar()
  }

  const segundos = Math.ceil(restante / 1000)
  const texto = feito ? 'Confirmado' : segurando ? `Continue segurando · ${segundos} s` : rotulo
  const anuncio = feito ? 'Confirmado.' : segurando ? `Segurando. Faltam ${segundos} segundos.` : ''

  return (
    <>
      <button
        type="button"
        className={`btn botao-segurar${segurando ? ' segurando' : ''}${feito ? ' feito' : ''}`}
        style={{ ['--segurar-ms' as string]: `${duracaoMs}ms` }}
        disabled={disabled || feito}
        autoFocus={autoFocus}
        aria-label={`${rotulo}: mantenha pressionado por ${Math.round(duracaoMs / 1000)} segundos`}
        onPointerDown={desce}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onPointerLeave={soltar}
        onKeyDown={teclaDesce}
        onKeyUp={teclaSobe}
        onBlur={soltar}
        onContextMenu={(e) => e.preventDefault()}
        // O clique (Enter rápido, toque curto) nunca confirma sozinho.
        onClick={(e) => e.preventDefault()}
      >
        <span className="botao-segurar-fill" aria-hidden="true" />
        <span className="botao-segurar-texto">{texto}</span>
      </button>
      <span className="botao-segurar-anuncio" role="status" aria-live="polite">
        {anuncio}
      </span>
    </>
  )
}
