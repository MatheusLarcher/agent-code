/**
 * Painel de desempenho do Monitor (4.4): só o que importa ao usuário — tempos médios. Quanto leva para
 * achar uma memória relevante, a escolha em geral, e quanto o agente demora para começar e terminar
 * a resposta. Hoje e últimos 7 dias, desta máquina.
 */
import type { ResumoPeriodo, ResumoUso } from '@shared/monitorMemorias'
import { segundos } from './arvore'

const t = (ms: number | null): string => (ms === null ? '—' : segundos(ms))

function Periodo({ nome, p }: { nome: string; p: ResumoPeriodo }): JSX.Element {
  return (
    <div className="mm-painel-periodo">
      <h3>
        {nome} <span className="mm-muted">· {p.mensagens} mensage{p.mensagens === 1 ? 'm' : 'ns'}</span>
      </h3>
      <dl>
        <div title="Média do tempo de escolha nas mensagens em que alguma memória entrou">
          <dt>Achar memória relevante</dt>
          <dd>{t(p.msAcharMemoria)}</dd>
        </div>
        <div title="Média do tempo de escolha em todas as mensagens, inclusive as sem memória">
          <dt>Escolha das memórias</dt>
          <dd>{t(p.msEscolha)}</dd>
        </div>
        <div title="Do envio até aparecer o primeiro texto da resposta">
          <dt>Começar a responder</dt>
          <dd>{t(p.msComecarResposta)}</dd>
        </div>
        <div title="Do envio até a resposta terminar">
          <dt>Resposta completa</dt>
          <dd>{t(p.msResposta)}</dd>
        </div>
      </dl>
    </div>
  )
}

export function PainelDesempenho({ resumo }: { resumo: ResumoUso | null }): JSX.Element | null {
  if (!resumo) return null
  return (
    <section className="mm-painel" aria-label="Tempos médios da escolha de memórias e da resposta">
      <Periodo nome="Hoje" p={resumo.hoje} />
      <Periodo nome="Últimos 7 dias" p={resumo.semana} />
    </section>
  )
}
