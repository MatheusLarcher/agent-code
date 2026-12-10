/**
 * O aviso de tarefa em segundo plano parada (main/fundo/tarefaSdk.ts): o agente já
 * foi acordado e a tarefa seguiu sem progresso. Só o usuário para — o app nunca
 * para sozinho. Mesmo componente no PC (o "Parar" vem do App pelo contexto) e no
 * celular (o "Parar" vai pela ponte).
 */
import { createContext, useContext, useState } from 'react'
import type { ChatEvent } from '../../../shared/ipc'
import { IconClock, IconStopSmall } from './Icons'
import './fundoAlerta.css'

export type FundoAlerta = Extract<ChatEvent, { kind: 'fundo-alerta' }>
/** Para a tarefa do aviso; true = parou. Quem chama avisa a falha (toast). */
export type PararFundo = (alerta: FundoAlerta) => Promise<boolean>

export const FundoAlertaContext = createContext<PararFundo | null>(null)

export function FundoAlertaCard({ m, parar }: { m: FundoAlerta; parar: PararFundo | null }): JSX.Element {
  const [estado, setEstado] = useState<'aberto' | 'parando' | 'parada'>(m.parada ? 'parada' : 'aberto')
  const parada = m.parada || estado === 'parada'
  const clicar = (): void => {
    if (!parar || estado !== 'aberto') return
    setEstado('parando')
    void parar(m)
      .then((ok) => setEstado(ok ? 'parada' : 'aberto'))
      .catch(() => setEstado('aberto'))
  }
  return (
    <section className={`fundo-alerta${parada ? ' parada' : ''}`} aria-label="Tarefa em segundo plano parada">
      <div className="fundo-alerta-head">
        <IconClock size={14} />
        <strong>{parada ? 'Tarefa em segundo plano parada por você' : 'Tarefa em segundo plano sem progresso'}</strong>
      </div>
      <p className="fundo-alerta-texto">{m.texto}</p>
      {!parada && parar && (
        <div className="fundo-alerta-acoes">
          <button
            type="button"
            className="btn fundo-alerta-parar"
            onClick={clicar}
            disabled={estado === 'parando'}
            data-tip="Para só esta tarefa; a conversa e o resto seguem"
          >
            <IconStopSmall size={12} />
            {estado === 'parando' ? 'Parando…' : 'Parar tarefa'}
          </button>
        </div>
      )}
    </section>
  )
}

/** A versão do chat do PC: o "Parar" vem do App. */
export function FundoAlertaNote({ m }: { m: FundoAlerta }): JSX.Element {
  return <FundoAlertaCard m={m} parar={useContext(FundoAlertaContext)} />
}
