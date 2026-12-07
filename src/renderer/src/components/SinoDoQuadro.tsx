/**
 * O sino do quadro (modelo do Orca): lista o que mudou desde a última vez que você olhou —
 * "Você precisa", concluído, reaberto, novo. Somado ao quadro sem mudar a estrutura dele:
 * o BoardPanel só passa os cartões e o selecionado, e recebe `naoLido` para o negrito.
 */
import { useEffect, useMemo, useState } from 'react'
import type { BoardItem } from '../../../shared/ipc'
import { gravarVistos, instantaneo, lerVistos, mudancasDoQuadro, type Mudanca, type Vistos } from './quadroNaoLidos'
import './sinoDoQuadro.css'

export function useNaoLidos(items: readonly BoardItem[], selecionado: BoardItem | null) {
  const [vistos, setVistos] = useState<Vistos | null>(() => lerVistos())

  // Primeira vez com cartões: tudo conta como visto (nada de negrito em massa ao abrir).
  useEffect(() => {
    if (vistos || items.length === 0) return
    const todos = Object.fromEntries(items.map((i) => [i.id, instantaneo(i)]))
    gravarVistos(todos)
    setVistos(todos)
  }, [items, vistos])

  // Abrir o cartão = ver a mudança.
  useEffect(() => {
    if (!selecionado) return
    setVistos((v) => {
      const novo = { ...(v ?? {}), [selecionado.id]: instantaneo(selecionado) }
      gravarVistos(novo)
      return novo
    })
  }, [selecionado])

  const mudancas = useMemo(() => mudancasDoQuadro(items, vistos), [items, vistos])
  const ids = useMemo(() => new Set(mudancas.map((m) => m.id)), [mudancas])
  return { mudancas, naoLido: (id: string) => ids.has(id) }
}

export function SinoDoQuadro({ mudancas, onAbrir }: { mudancas: readonly Mudanca[]; onAbrir(id: string): void }): JSX.Element {
  const [aberto, setAberto] = useState(false)
  const n = mudancas.length
  const rotulo = n === 0 ? 'Nada novo no quadro' : `${n} ${n === 1 ? 'mudança' : 'mudanças'} no quadro`
  return (
    <span className="sino-quadro">
      <button type="button" className={`nav-btn sino-botao${n > 0 ? ' tem' : ''}`} aria-label={rotulo} title={rotulo} aria-expanded={aberto} onClick={() => setAberto((a) => !a)}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Zm4 4h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {n > 0 && <span className="sino-ponto" aria-hidden="true" />}
      </button>
      {aberto && (
        <div className="sino-lista" role="dialog" aria-label="Mudanças no quadro">
          {n === 0 ? (
            <p className="sino-vazio">Nada novo no quadro desde a última vez que você olhou.</p>
          ) : (
            mudancas.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`sino-item ${m.tipo}`}
                onClick={() => {
                  setAberto(false)
                  onAbrir(m.id)
                }}
              >
                {m.texto}
              </button>
            ))
          )}
        </div>
      )}
    </span>
  )
}
