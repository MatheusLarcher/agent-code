/** O botão "Personalizar" das abas do topo: esconder Quadro e Memórias. Conversa e Escritório são fixas. */
import { useEffect, useRef, useState } from 'react'
import '../painelDireito/personalizarPainel.css'
import { ABAS_TOPO_OPCIONAIS, type AbaTopoOpcional } from './mainTabState'

const NOMES: Record<AbaTopoOpcional, { nome: string; dica: string }> = {
  quadro: { nome: 'Quadro', dica: 'Os pedidos de todos os projetos' },
  memorias: { nome: 'Memórias', dica: 'Como cada mensagem escolhe as memórias' }
}

export function PersonalizarAbasTopo({
  visiveis,
  onMudar
}: {
  visiveis: readonly AbaTopoOpcional[]
  onMudar(abas: AbaTopoOpcional[]): void
}): JSX.Element {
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
  const alternar = (id: AbaTopoOpcional): void =>
    onMudar(ABAS_TOPO_OPCIONAIS.filter((a) => (a === id ? !visiveis.includes(a) : visiveis.includes(a))))
  return (
    <div className="personalizar personalizar-topo" ref={ref}>
      <button
        type="button"
        className="nav-btn personalizar-botao"
        aria-label="Personalizar abas"
        aria-expanded={aberto}
        data-tip="Escolher as abas que aparecem aqui"
        onClick={() => setAberto((a) => !a)}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="10" cy="17" r="2" />
        </svg>
      </button>
      {aberto && (
        <div className="personalizar-lista" role="dialog" aria-label="Abas do topo">
          <p className="personalizar-titulo">Abas do topo</p>
          {(['Conversa', 'Escritório'] as const).map((nome) => (
            <div key={nome} className="personalizar-item ligado">
              <label title="Esta aba fica sempre visível">
                <input type="checkbox" checked disabled />
                {nome}
                <span className="personalizar-fixa">fixa</span>
              </label>
            </div>
          ))}
          {ABAS_TOPO_OPCIONAIS.map((id) => {
            const ligado = visiveis.includes(id)
            return (
              <div key={id} className={`personalizar-item${ligado ? ' ligado' : ''}`}>
                <label title={NOMES[id].dica}>
                  <input type="checkbox" checked={ligado} onChange={() => alternar(id)} />
                  {NOMES[id].nome}
                </label>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
