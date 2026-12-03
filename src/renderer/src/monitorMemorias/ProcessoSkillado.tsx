/**
 * Aba Memórias: o processo de escolha das skills da conversa (Skillado), no mesmo desenho da árvore em
 * degraus — histórico (o que pedidos parecidos usaram), a decisão do modelo, a trava do "carregar" e o que
 * foi junto do pedido. Recomendada = dica ao agente; carregada = o manual foi junto; "ligar" = manda o
 * manual na próxima mensagem.
 */
import { useEffect, useState } from 'react'
import type { EventoSkilladoTela, PassoSkillado } from '@shared/skillado'
import { IconCheckCircle, IconSparkStar, IconUnlock, IconUsers } from '../components/Icons'
import { segundos } from './arvore'

const TITULO: Record<PassoSkillado['etapa'], string> = {
  historico: 'Seu histórico',
  conta: 'Decidido sem o modelo',
  modelo: 'Decisão do modelo',
  trava: 'Carregar sozinho?',
  resultado: 'Foi junto do pedido'
}

function Icone({ etapa }: { etapa: PassoSkillado['etapa'] }): JSX.Element {
  if (etapa === 'historico') return <IconUsers size={14} className="mm-arv-ic-estrutura" />
  if (etapa === 'trava') return <IconUnlock size={14} className="mm-arv-ic-estrutura" />
  if (etapa === 'resultado') return <IconCheckCircle size={14} className="mm-arv-ic-estrutura" />
  return <IconSparkStar size={14} className="mm-arv-ic-estrutura" />
}

export function useSkilladoDaConversa(convId: string | undefined): EventoSkilladoTela | null {
  const [e, setE] = useState<EventoSkilladoTela | null>(null)
  useEffect(() => {
    setE(null)
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!convId || typeof api?.onSkillado !== 'function') return
    let vivo = true
    void api.skilladoUltimo?.(convId).then((u) => vivo && u && setE(u), () => undefined)
    const parar = api.onSkillado((x) => x.convId === convId && setE(x))
    return () => {
      vivo = false
      parar()
    }
  }, [convId])
  return e
}

export function ProcessoSkillado({ convId }: { convId: string | undefined }): JSX.Element | null {
  const e = useSkilladoDaConversa(convId)
  if (!e) return null
  return (
    <div className="mm-skillado">
      <h3 className="mm-skillado-titulo">
        <IconSparkStar size={14} /> Escolha das skills <span className="mm-muted">· última mensagem desta conversa{e.ms > 0 && e.estado !== 'pensando' ? ` · ${segundos(e.ms)}` : ''}</span>
      </h3>
      {e.estado === 'pensando' && !e.passos.length && <p className="mm-muted">Escolhendo…</p>}
      <ol className="mm-arvore" aria-label="Como as skills foram escolhidas">
        {e.passos.map((p) => (
          <li key={p.etapa} className={`mm-arv-linha mm-arv-${p.etapa === 'resultado' ? 'prompt' : 'tema'}`}>
            <span className="mm-arv-ms">{segundos(p.ms)}</span>
            <div className="mm-arv-corpo">
              <div className="mm-arv-topo">
                <Icone etapa={p.etapa} />
                <strong>{TITULO[p.etapa]}</strong>
                <span className="mm-arv-texto">{p.texto}</span>
              </div>
              {!!p.skills?.length && (
                <div className="mm-arv-chips">
                  {p.skills.map((s) => {
                    const carregada = p.etapa !== 'historico' && e.carregou && e.carregar === s.nome
                    const ligada = e.fixadas.includes(s.nome)
                    const naConversa = !carregada && (e.naConversa ?? []).includes(s.nome)
                    return (
                      <span key={s.nome} className={`mm-arv-chip${carregada || ligada ? ' mm-arv-escolhida' : naConversa ? ' na-conversa' : ''}`}>
                        <IconSparkStar size={13} className="mm-arv-ic" />
                        {s.nome}
                        {s.nota !== undefined && <b>{s.nota}×</b>}
                        {p.etapa === 'modelo' && (carregada ? <small className="mm-arv-fora">carregada</small> : naConversa ? <small className="mm-arv-fora">na conversa</small> : ligada ? <small className="mm-arv-fora">na próxima</small> : (
                          <button type="button" className="skill-ligar" title="Mandar o manual desta skill junto da próxima mensagem" onClick={() => void window.api.fixarSkill(e.convId, s.nome)}>
                            ligar
                          </button>
                        ))}
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className="mm-muted mm-skillado-legenda">
        Recomendada: dica ao agente, que decide se abre. Carregada: o manual foi junto do pedido (regra sua ou skill citada). Na conversa: o manual já está nesta conversa. Ligar: o manual vai inteiro junto da sua próxima mensagem.
      </p>
    </div>
  )
}
