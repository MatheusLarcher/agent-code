/**
 * A árvore em degraus na tela (arvore.ts): uma linha por passo, revelada pela linha do tempo.
 * Memória = ícone de mente na cor do TIPO (regra, projeto…) + símbolo e cor do NÍVEL; a estrutura
 * que a busca percorre (tema, degraus) leva o ícone de grafo.
 */
import { GRUPOS_MEMORIA, NIVEIS_MEMORIA, type ExecucaoMonitor, type GrafoMonitor } from '@shared/monitorMemorias'
import { IconBrain, IconGrafo } from '../components/Icons'
import { linhasDaArvore, segundos, type Etiqueta } from './arvore'

function Chip({ e }: { e: Etiqueta }): JSX.Element {
  const classe = ['mm-arv-chip', e.tipo ? `mm-arv-${e.tipo}` : '', e.escolhida ? 'mm-arv-escolhida' : '', e.certa ? 'mm-arv-certa' : '', e.avaliada === false ? 'mm-arv-nao-avaliada' : ''].filter(Boolean).join(' ')
  const grupo = e.grupo ? GRUPOS_MEMORIA[e.grupo] : undefined
  const nivel = e.nivel ? NIVEIS_MEMORIA[e.nivel] : undefined
  const dica = [e.id, grupo?.nome, nivel?.nome].filter(Boolean).join(' · ')
  return (
    <span className={classe} title={dica}>
      {e.tema ? <IconGrafo size={13} className="mm-arv-ic" /> : <IconBrain size={13} className="mm-arv-ic" style={{ color: grupo?.cor }} aria-label={grupo?.nome} />}
      {nivel && (
        <span className="mm-arv-nivel" style={{ color: nivel.cor }} aria-label={`nível ${nivel.nome}`}>
          {nivel.simbolo}
        </span>
      )}
      {e.nome}
      {e.chance !== undefined && <b>{e.chance.toFixed(2).replace('.', ',')}</b>}
      {e.foraDoTema && <small className="mm-arv-fora">outro tema</small>}
    </span>
  )
}

export function ArvoreDegraus({ execucao, ate, grafo }: { execucao: ExecucaoMonitor | null; ate: number; grafo: GrafoMonitor | null }): JSX.Element {
  if (!execucao) return <p className="mm-muted mm-vazio">Mande uma mensagem numa conversa: a escolha das memórias aparece aqui, degrau por degrau.</p>
  const linhas = linhasDaArvore(execucao, grafo)
  return (
    <ol className="mm-arvore" aria-label="Como a memória foi escolhida">
      {linhas.map((l) => {
        const visivel = l.quadro <= ate
        const estrutura = l.tipo === 'tema' || l.tipo === 'degrau'
        const classe = ['mm-arv-linha', `mm-arv-${l.tipo}`, l.estado ? `mm-arv-${l.estado}` : '', visivel ? '' : 'mm-arv-oculta', l.quadro === ate ? 'mm-arv-agora' : ''].filter(Boolean).join(' ')
        const nivelDoDegrau = l.tipo === 'degrau' ? NIVEIS_MEMORIA[l.chave.replace('degrau-', '').replace('observacao-fast', 'observacao')] : undefined
        return (
          <li key={l.chave} className={classe} aria-hidden={!visivel}>
            <span className="mm-arv-ms">{segundos(l.ms)}</span>
            <div className="mm-arv-corpo">
              <div className="mm-arv-topo">
                {estrutura && <IconGrafo size={14} className="mm-arv-ic-estrutura" aria-label="grafo" />}
                {nivelDoDegrau && (
                  <span className="mm-arv-nivel" style={{ color: nivelDoDegrau.cor }}>
                    {nivelDoDegrau.simbolo}
                  </span>
                )}
                <strong>{l.titulo}</strong>
                {l.texto && <span className="mm-arv-texto">{l.texto}</span>}
              </div>
              {l.etiquetas.length > 0 && (
                <div className="mm-arv-chips">
                  {l.etiquetas.map((e) => (
                    <Chip key={e.id} e={l.tipo === 'degrau' && l.estado !== 'pulado' && !e.avaliada ? { ...e, avaliada: false } : e} />
                  ))}
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Legenda atrás de um "?" (pedido do usuário, 30/11): tipos (cor da mente) e níveis (símbolo). */
export function LegendaArvore(): JSX.Element {
  return (
    <details className="mm-ajuda">
      <summary className="mm-botao" aria-label="O que significam as cores e os símbolos" title="O que significam as cores e os símbolos">
        ?
      </summary>
      <div className="mm-ajuda-caixa">
        <p className="mm-muted">Cor da mente = tipo</p>
        {Object.entries(GRUPOS_MEMORIA).map(([k, g]) => (
          <span key={k}>
            <IconBrain size={12} style={{ color: g.cor }} /> {g.nome}
          </span>
        ))}
        <p className="mm-muted">Símbolo = nível</p>
        {Object.entries(NIVEIS_MEMORIA).map(([k, n]) => (
          <span key={k}>
            <b style={{ color: n.cor }}>{n.simbolo}</b> {n.nome}
          </span>
        ))}
        <p className="mm-muted">Outros</p>
        <span>
          <i className="lg-escolhida" /> entrou no prompt
        </span>
        <span>
          <IconGrafo size={12} /> estrutura da busca
        </span>
      </div>
    </details>
  )
}
