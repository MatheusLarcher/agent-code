/**
 * Painel "Skillado" no fundo da barra lateral, logo acima do de Memórias e no mesmo desenho: qual skill
 * o Skillado indicou para a mensagem mais recente (de qualquer conversa) e qual foi carregada junto do
 * pedido. Enquanto decide, o nó pulsa; o resultado fica até a próxima mensagem, e cada recomendada tem
 * "ligar" (o manual vai inteiro junto da próxima mensagem daquela conversa).
 */
import { useEffect, useState } from 'react'
import type { EventoSkilladoTela } from '@shared/skillado'
import { IconSparkStar } from './Icons'

export function useSkilladoAtual(): EventoSkilladoTela | null {
  const [atual, setAtual] = useState<EventoSkilladoTela | null>(null)
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.onSkillado !== 'function') return
    // A decisão fica até a próxima mensagem: dá tempo de "ligar" uma recomendada.
    return api.onSkillado((e) => setAtual(e))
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
        <ul className="mem-chips" aria-label="Skills recomendadas">
          {e.indicar.map((nome) => {
            const carregada = e.carregou && e.carregar === nome
            const ligada = e.fixadas.includes(nome)
            const naConversa = !carregada && (e.naConversa ?? []).includes(nome)
            return (
              <li key={nome} className={carregada || ligada ? 'mem-chip escolhida' : naConversa ? 'mem-chip na-conversa' : 'mem-chip'}>
                <IconSparkStar size={12} aria-hidden="true" />
                <span className="mem-chip-nome" title={nome}>{nome}</span>
                {carregada ? (
                  <b title="O manual foi junto do pedido">carregada</b>
                ) : naConversa ? (
                  <b title="O manual já está nesta conversa (carregado antes ou aberto pelo agente)">na conversa</b>
                ) : ligada ? (
                  <b title="O manual vai inteiro junto da sua próxima mensagem">na próxima</b>
                ) : (
                  <button type="button" className="skill-ligar" title="Mandar o manual desta skill junto da sua próxima mensagem" onClick={() => void window.api.fixarSkill(e.convId, nome)}>
                    ligar
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
