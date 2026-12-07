/** O botão "Personalizar" das abas da direita: escolher quais painéis aparecem e a ordem. */
import { useEffect, useRef, useState } from 'react'
import { alternarAba, CATALOGO_PAINEIS, moverAba, type PainelId } from './modelo'
import './personalizarPainel.css'

export function PersonalizarPainel({ abas, onMudar }: { abas: readonly PainelId[]; onMudar(abas: PainelId[]): void }): JSX.Element {
  const [aberto, setAberto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!aberto) return
    const fora = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAberto(false)
    }
    window.addEventListener('mousedown', fora)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', fora)
      window.removeEventListener('keydown', esc)
    }
  }, [aberto])
  // Os ligados na ordem escolhida, depois os desligados.
  const ordem = [...abas, ...CATALOGO_PAINEIS.map((p) => p.id).filter((id) => !abas.includes(id))]
  return (
    <div className="personalizar" ref={ref}>
      <button
        type="button"
        className="nav-btn personalizar-botao"
        aria-label="Personalizar painel"
        aria-expanded={aberto}
        data-tip="Personalizar: escolher os painéis e a ordem"
        onClick={() => setAberto((a) => !a)}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
        </svg>
      </button>
      {aberto && (
        <div className="personalizar-lista" role="dialog" aria-label="Painéis da direita">
          <p className="personalizar-titulo">Painéis da direita</p>
          {ordem.map((id) => {
            const p = CATALOGO_PAINEIS.find((x) => x.id === id)!
            const ligado = abas.includes(id)
            const pos = abas.indexOf(id)
            return (
              <div key={id} className={`personalizar-item${ligado ? ' ligado' : ''}`}>
                <label title={p.dica}>
                  <input type="checkbox" checked={ligado} disabled={ligado && abas.length === 1} onChange={() => onMudar(alternarAba(abas, id))} />
                  {p.nome}
                </label>
                {ligado && (
                  <span className="personalizar-ordem">
                    <button type="button" aria-label={`Subir ${p.nome}`} disabled={pos === 0} onClick={() => onMudar(moverAba(abas, id, -1))}>
                      ↑
                    </button>
                    <button type="button" aria-label={`Descer ${p.nome}`} disabled={pos === abas.length - 1} onClick={() => onMudar(moverAba(abas, id, 1))}>
                      ↓
                    </button>
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
