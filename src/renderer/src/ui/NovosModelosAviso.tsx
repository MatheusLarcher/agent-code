/**
 * Aviso de modelos novos da Anthropic: confere ao montar (App já carregado) e
 * a cada 2 h; cada modelo é avisado uma vez só (ids guardados no localStorage).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ModeloNovo } from '@shared/novosModelos'
import { fmtData } from './NovidadesDialog'

export const INTERVALO_MS = 2 * 60 * 60 * 1000
const CHAVE = 'agentcode.modelos.avisados'

function lerAvisados(): Set<string> {
  try {
    const lista: unknown = JSON.parse(localStorage.getItem(CHAVE) ?? '[]')
    return new Set(Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function gravarAvisados(ids: Iterable<string>): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify([...new Set([...lerAvisados(), ...ids])]))
  } catch {
    // sem armazenamento, o aviso pode voltar na próxima abertura
  }
}

export function NovosModelosAviso(): JSX.Element | null {
  const [novos, setNovos] = useState<ModeloNovo[]>([])
  const okRef = useRef<HTMLButtonElement>(null)
  const aberto = novos.length > 0

  useEffect(() => {
    const checar = (): void => {
      Promise.resolve()
        .then(() => window.api.novosModelos())
        .then((lista) => {
          const avisados = lerAvisados()
          const chegaram = lista.filter((m) => !avisados.has(m.id))
          if (!chegaram.length) return
          setNovos((atual) =>
            [...atual, ...chegaram.filter((m) => !atual.some((a) => a.id === m.id))].sort((a, b) => b.lancadoEm.localeCompare(a.lancadoEm))
          )
        })
        .catch(() => {})
    }
    checar()
    const t = setInterval(checar, INTERVALO_MS)
    return () => clearInterval(t)
  }, [])

  const fechar = useCallback((): void => {
    gravarAvisados(novos.map((m) => m.id))
    setNovos([])
  }, [novos])

  useEffect(() => {
    if (!aberto) return
    okRef.current?.focus()
    // Captura: o Esc fecha só este aviso, não o que estiver por trás.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      fechar()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [aberto, fechar])

  if (!aberto) return null
  const um = novos.length === 1
  return (
    <div className="modal-overlay" onClick={fechar}>
      <div
        className="modal-card novidades-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="novos-modelos-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal-title" id="novos-modelos-title">
          {um ? 'Saiu um modelo novo do Claude' : 'Saíram modelos novos do Claude'}
        </h3>
        <p className="modal-message">
          {um
            ? 'Ele ainda não aparece na escolha de modelo. Vai aparecer quando o Agent Code for atualizado.'
            : 'Eles ainda não aparecem na escolha de modelo. Vão aparecer quando o Agent Code for atualizado.'}
        </p>
        <ul className="novidades-list">
          {novos.map((m) => (
            <li key={m.id} className="novidades-item atual">
              <div className="novidades-head">
                <span className="novidades-versao">{m.nome}</span>
                <span className="novidades-data">lançado em {fmtData(m.lancadoEm.slice(0, 10))}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="modal-actions">
          <button type="button" className="btn primary" ref={okRef} onClick={fechar}>
            Entendi
          </button>
        </div>
      </div>
    </div>
  )
}
