/**
 * Painel "Skillado" no fundo da barra lateral, logo acima do de Memórias e no mesmo desenho: qual skill
 * o Skillado indicou para a mensagem mais recente (de qualquer conversa) e qual foi carregada junto do
 * pedido. Enquanto decide, o nó pulsa; terminado, o resultado fica alguns segundos e volta a esperar.
 */
import { useEffect, useState } from 'react'
import type { EventoSkilladoTela } from '@shared/skillado'
import { IconSparkStar } from './Icons'

/** Quanto tempo a decisão fica no painel depois de pronta. */
export const SKILLADO_RESULTADO_MS = 8_000

export function useSkilladoAtual(): EventoSkilladoTela | null {
  const [atual, setAtual] = useState<EventoSkilladoTela | null>(null)
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.onSkillado !== 'function') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const parar = api.onSkillado((e) => {
      clearTimeout(timer)
      setAtual(e)
      if (e.estado !== 'pensando') timer = setTimeout(() => setAtual(null), SKILLADO_RESULTADO_MS)
    })
    return () => {
      parar()
      clearTimeout(timer)
    }
  }, [])
  return atual
}

function frase(e: EventoSkilladoTela | null): string {
  if (!e) return 'aguardando uma mensagem'
  if (e.estado === 'pensando') return 'escolhendo as skills'
  if (e.estado === 'erro') return 'não conseguiu decidir agora'
  if (!e.indicar.length) return 'nenhuma skill para este pedido'
  return e.indicar.length === 1 ? 'indicou 1 skill' : `indicou ${e.indicar.length} skills`
}

export function PainelSkillado({ titulos }: { titulos: Map<string, string> }): JSX.Element {
  const e = useSkilladoAtual()
  const ativo = e !== null
  const tipo = !e ? 'parado' : e.estado === 'pensando' ? 'pensando' : e.estado === 'erro' ? 'erro' : 'prompt'
  const segundos = e && e.estado !== 'pensando' && e.ms > 0 ? `${(e.ms / 1000).toFixed(1).replace('.', ',')} s` : ''
  return (
    <section className={ativo ? 'side-memorias side-skillado ativa' : 'side-memorias side-skillado'}>
      <div className="side-memorias-head">
        <IconSparkStar size={13} className="side-memorias-ic" aria-hidden="true" />
        <span className="side-section-title">Skillado</span>
        {e && titulos.get(e.convId) && <span className="mem-passo-conv">{titulos.get(e.convId)}</span>}
        {e?.estado === 'pensando' && <span className="side-memorias-ponto" aria-hidden="true" />}
      </div>
      <div className="side-memorias-linha" aria-live="polite">
        <div key={`${e?.convId ?? ''}${e?.estado ?? 'parado'}`} className={`mem-passo entra mem-passo-${tipo}`}>
          <span className={`mem-no mem-no-${tipo}`}>
            <IconSparkStar size={13} aria-hidden="true" />
          </span>
          <span className={tipo === 'parado' ? 'mem-passo-texto parado' : 'mem-passo-texto'} title={e?.motivo || undefined}>
            {frase(e)}
          </span>
          {segundos && <span className="mem-ms">{segundos}</span>}
        </div>
      </div>
      {e?.estado === 'pronto' && e.indicar.length > 0 && (
        <ul className="mem-chips" aria-label="Skills indicadas">
          {e.indicar.map((nome) => {
            const carregada = e.carregou && e.carregar === nome
            return (
              <li key={nome} className={carregada ? 'mem-chip escolhida' : 'mem-chip'} title={carregada ? 'Carregada junto do pedido' : 'Indicada ao agente'}>
                <IconSparkStar size={12} aria-hidden="true" />
                <span className="mem-chip-nome">{nome}</span>
                {carregada && <b>carregada</b>}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
