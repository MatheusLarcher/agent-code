/**
 * Sinais do git no cabeçalho da conversa (●N ↑N ↓N), somente leitura. Fica fora do
 * título (tocar no título volta à lista). Tocar abre a folha "Situação no GitHub" com os
 * três textos e o aviso de que salvar/enviar/baixar é no PC. Sinal zerado some; tudo
 * zerado, sem conexão, Sandbox ou projeto que não é repositório: o botão some.
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { aheadLabel, behindLabel, dirtyLabel } from '@shared/gitSignalTexts'
import { BACK, useBackHandler } from '../shell/backButton'
import { projectLabel } from '../ui/ProjectLogo'
import { gitSignalsSummary, hasGitSignals, useGitSignals } from './useGitSignals'
import '../styles/gitSignals.css'

type Glyph = 'dot' | 'up' | 'down' | 'pc'

/** Ícones de traço do mockup (viewBox 16); o ponto é o único preenchido. */
function Glyph({ name, size = 12 }: { name: Glyph; size?: number }): JSX.Element {
  return (
    <svg className="gs-i" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {name === 'dot' && <circle cx="8" cy="8" r="4" fill="currentColor" stroke="none" />}
      {name === 'up' && <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />}
      {name === 'down' && <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />}
      {name === 'pc' && (
        <>
          <rect x="2" y="3" width="12" height="8" rx="1.5" />
          <path d="M6 13.5h4M8 11v2.5" />
        </>
      )}
    </svg>
  )
}

export function GitSignalsButton({ cwd, busy }: { cwd: string; busy: boolean }): JSX.Element | null {
  const signals = useGitSignals(cwd, busy)
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const visible = hasGitSignals(signals)
  const showSheet = open && visible

  const close = (): void => {
    setOpen(false)
    btnRef.current?.focus()
  }
  useBackHandler(BACK.modal, close, showSheet)
  useEffect(() => {
    if (!showSheet) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [showSheet])
  // Sumiu (sem conexão, tudo salvo/enviado, trocou de conversa): a folha não reabre sozinha.
  useEffect(() => {
    if (!visible) setOpen(false)
  }, [visible])

  if (!visible) return null
  const rows = [
    { n: signals.changed, glyph: 'dot' as const, tone: 'dirty', text: dirtyLabel(signals.changed) },
    { n: signals.ahead, glyph: 'up' as const, tone: '', text: aheadLabel(signals.ahead) },
    { n: signals.behind, glyph: 'down' as const, tone: 'down', text: behindLabel(signals.behind) }
  ].filter((r) => r.n > 0)

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`git-signals${showSheet ? ' pressed' : ''}`}
        aria-label={gitSignalsSummary(signals)}
        aria-haspopup="dialog"
        aria-expanded={showSheet}
        onClick={() => setOpen(true)}
      >
        {rows.map((r) => (
          <span key={r.glyph} className={r.tone || 'up'}>
            <Glyph name={r.glyph} />
            {r.n}
          </span>
        ))}
      </button>
      {showSheet &&
        createPortal(
          <div className="modal-overlay" onClick={close}>
            <div className="modal-card git-sheet" role="dialog" aria-modal="true" aria-label="Situação no GitHub" onClick={(e) => e.stopPropagation()}>
              <div className="git-sheet-grab" aria-hidden="true" />
              <h3>{projectLabel(cwd)} no GitHub</h3>
              <ul>
                {rows.map((r) => (
                  <li key={r.glyph}>
                    <span className={`n ${r.tone}`}>
                      <Glyph name={r.glyph} size={13} />
                      {r.n}
                    </span>
                    <span>{r.text}</span>
                  </li>
                ))}
              </ul>
              <div className="git-sheet-hint">
                <Glyph name="pc" size={16} />
                <span>Para salvar, enviar ou baixar, use o Agent Code no computador.</span>
              </div>
              <button type="button" className="git-sheet-close" autoFocus onClick={close}>
                Fechar
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
