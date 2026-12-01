/**
 * O aviso do PO antes de o agente rodar (decisão do usuário, 30/11: mostra e segue): os cartões que
 * esperam você e parecem resolvidos, obsoletos ou estão parados há 24 h ou mais (po/esperaRevisao.ts).
 * Cada um: Concluir, Dispensar ou Continua esperando. Não segura a mensagem.
 */
import { useEffect, useState } from 'react'
import type { ItemEsperaRevisao } from '@shared/poEspera'
import './avisoEspera.css'

const ROTULO: Record<ItemEsperaRevisao['sinal'], string> = {
  resolvido: 'parece resolvido',
  'talvez-resolvido': 'pode já estar resolvido',
  obsoleto: 'parece obsoleto',
  parado: 'parado'
}

export function AvisoEspera({ convId }: { convId: string | null }): JSX.Element | null {
  const [itens, setItens] = useState<ItemEsperaRevisao[]>([])
  const [aberto, setAberto] = useState(true)
  useEffect(() => {
    setItens([])
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!convId || typeof api?.onPoAvisoEspera !== 'function') return
    return api.onPoAvisoEspera((aviso) => {
      if (aviso.convId !== convId) return
      setItens(aviso.itens)
      setAberto(true)
    })
  }, [convId])
  if (!itens.length) return null
  const tirar = (id: string): void => setItens((xs) => xs.filter((x) => x.cardId !== id))
  const agir = async (item: ItemEsperaRevisao, acao: 'concluir' | 'dispensar' | 'manter'): Promise<void> => {
    tirar(item.cardId)
    if (acao === 'concluir') await window.api.boardMove(item.cardId, 'completed').catch(() => undefined)
    if (acao === 'dispensar') await window.api.boardDismiss(item.cardId, true).catch(() => undefined)
  }
  const fortes = itens.filter((i) => i.sinal !== 'parado').length
  return (
    <div className="aviso-espera" role="status">
      <button type="button" className="aviso-espera-topo" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
        <strong>PO:</strong> {itens.length} {itens.length === 1 ? 'cartão espera' : 'cartões esperam'} você
        {fortes > 0 && ` · ${fortes} ${fortes === 1 ? 'parece resolvido ou obsoleto' : 'parecem resolvidos ou obsoletos'}`}
        <small>{aberto ? 'esconder' : 'ver'}</small>
      </button>
      {aberto && (
        <ul>
          {itens.map((i) => (
            <li key={i.cardId} className={`sinal-${i.sinal}`}>
              <span className="aviso-espera-texto">
                <b>{i.titulo}</b> <em>{ROTULO[i.sinal]}</em>
                <small>
                  {i.motivo}
                  {i.ia ? ' (revisado pela IA)' : ''} · espera há {i.horas} h
                </small>
              </span>
              <span className="aviso-espera-acoes">
                <button type="button" onClick={() => void agir(i, 'concluir')}>Concluir</button>
                <button type="button" onClick={() => void agir(i, 'dispensar')}>Dispensar</button>
                <button type="button" onClick={() => void agir(i, 'manter')}>Continua esperando</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
