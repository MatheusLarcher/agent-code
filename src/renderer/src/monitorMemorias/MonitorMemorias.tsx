/**
 * Monitor de memórias (D73): cada seleção de memórias, ao vivo — palavras-chave, tema, a descida
 * pelos níveis com as candidatas e a chance de cada uma, a decisão e o tempo de cada etapa.
 * Abre também os registros dos testes da árvore (scripts/arvore/medir-descida.ts).
 */
import './monitorMemorias.css'
import { ProcessoSkillado } from './ProcessoSkillado'
import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps } from 'react'
import type { ExecucaoMonitor, GrafoMonitor, PassoMonitor, ResumoUso } from '@shared/monitorMemorias'
import { ArvoreDegraus, LegendaArvore } from './ArvoreDegraus'
import { AjudaMemorias } from '../ajuda/AjudaMemorias'
// O grafo (sigma, WebGL) só carrega quando a visão Grafo abre: o app não paga por ele ao abrir,
// e os testes do App (sem WebGL no jsdom) voltam a carregar — falhavam desde 29/11.
const GrafoSobDemanda = lazy(() =>
  import('./GrafoBusca').then((m) => ({
    default: (p: ComponentProps<typeof m.GrafoBusca>) => (
      <m.GrafoProtegido>
        <m.GrafoBusca {...p} />
      </m.GrafoProtegido>
    )
  }))
)
import { montarQuadros } from './quadros'
import { linhasDaArvore, quadrosDaArvore, segundos } from './arvore'
import { PainelDesempenho } from './PainelDesempenho'
import { IconBrain, IconClock } from '../components/Icons'

const NOME_DEGRAU: Record<string, string> = { 'observacao-fast': 'Observações e fast', curto: 'Curto (até 7 dias)', medio: 'Médio (até 60 dias)', longo: 'Longo (60+ dias)', geral: 'Regras gerais' }
const NOME_RESULTADO: Record<string, string> = { forte: 'achou — parou aqui', duvida: 'dúvida — desce', nada: 'nada forte — desce', vazio: 'nível vazio', 'fora-da-busca': 'nenhuma candidata' }
const nomeMemoria = (id: string): string => id.replace(/\.md$/, '').replace(/-/g, ' ')

/** O que entrou no prompt, em palavras. */
function resumo(e: ExecucaoMonitor): string {
  if (e.estado === 'rodando') return 'selecionando…'
  if (e.estado === 'erro') return 'sem decisão'
  if (e.enviadas == null) return e.origem === 'teste' ? 'iria para a IA' : 'sem decisão'
  return e.enviadas.length ? `${e.enviadas.length} memória${e.enviadas.length > 1 ? 's' : ''}` : 'sem injeção'
}

/** Nos testes: a decisão bate com a resposta certa? */
function acerto(e: ExecucaoMonitor): 'certo' | 'errado' | 'ia' | null {
  if (e.origem !== 'teste' || !e.esperadas) return null
  if (e.enviadas == null) return 'ia'
  const esp = new Set(e.esperadas)
  if (!esp.size) return e.enviadas.length ? 'errado' : 'certo'
  return e.enviadas.some((id) => esp.has(id)) && e.enviadas.every((id) => esp.has(id)) ? 'certo' : 'errado'
}

function Passo({ p, esperadas }: { p: PassoMonitor; esperadas: Set<string> }): JSX.Element {
  const d = p.dados
  let corpo: JSX.Element | null = null
  if (p.etapa === 'palavras-chave') {
    const ps = (d.palavras as Array<{ palavra: string; origem: string; peso: number; fonte: string }>) ?? []
    corpo = ps.length ? (
      <div className="mm-chips">
        {ps.map((k) => (
          <span key={k.palavra} className={`mm-chip mm-${k.origem}`} title={`${k.origem} · peso ${k.peso} · da ${k.fonte}`}>
            {k.palavra}
          </span>
        ))}
      </div>
    ) : (
      <span className="mm-muted">nenhuma palavra-chave</span>
    )
  } else if (p.etapa === 'tema') {
    corpo = (
      <span>
        <b>{(d.tema as string) ?? 'nenhum'}</b> <span className="mm-muted">· {d.por === 'palavras-chave' ? 'pela entidade da mensagem' : d.por === 'conversa' ? 'o tema que a conversa já tinha' : d.por === 'busca' ? 'pelas 5 primeiras da busca' : 'sem tema: acervo todo'}</span>
      </span>
    )
  } else if (p.etapa === 'degrau') {
    const cands = (d.candidatas as Array<{ id: string; chance: number }>) ?? []
    corpo = (
      <div>
        <div className="mm-degrau-topo">
          <b>{NOME_DEGRAU[d.degrau as string] ?? String(d.degrau)}</b>
          <span className="mm-muted"> · {String(d.memorias)} {d.memorias === 1 ? 'memória' : 'memórias'}</span>
          <span className={`mm-res mm-res-${d.resultado as string}`}>
            {d.degrau === 'geral' ? (d.resultado === 'forte' ? 'achou' : d.resultado === 'duvida' ? 'dúvida' : NOME_RESULTADO[d.resultado as string] ?? String(d.resultado)) : NOME_RESULTADO[d.resultado as string] ?? String(d.resultado)}
          </span>
        </div>
        {cands.map((c) => (
          <div key={c.id} className={`mm-cand${esperadas.has(c.id) ? ' mm-certa' : ''}`}>
            <span className="mm-cand-nome" title={c.id}>
              {nomeMemoria(c.id)}
            </span>
            <span className="mm-barra" aria-hidden="true">
              <i style={{ width: `${Math.round(c.chance * 100)}%` }} className={c.chance >= 0.8 ? 'alta' : c.chance >= 0.5 ? 'media' : ''} />
            </span>
            <span className="mm-num">{c.chance.toFixed(2)}</span>
          </div>
        ))}
      </div>
    )
  } else if (p.etapa === 'decisao') {
    const inj = (d.injetar as string[]) ?? []
    corpo = d.precisaIA ? <span>nada forte → <b>decide a IA</b></span> : <span>o algoritmo decidiu sozinho: <b>{inj.map(nomeMemoria).join(', ')}</b></span>
  }
  return (
    <li className={`mm-passo mm-${p.etapa}`}>
      <span className="mm-ms">{segundos(p.ms)}</span>
      <div className="mm-passo-corpo">{corpo}</div>
    </li>
  )
}

export function MonitorMemorias(): JSX.Element {
  const [execs, setExecs] = useState<ExecucaoMonitor[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [aoVivo, setAoVivo] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [idx, setIdx] = useState(0)
  const [tocando, setTocando] = useState(true)
  const [lento, setLento] = useState(false)
  // A árvore no centro já mostra cada passo: a coluna de detalhes começa fechada.
  const [detalhes, setDetalhes] = useState(false)


  // Painel de desempenho: carrega ao abrir e de novo quando uma escolha termina (o registro é gravado logo depois).
  const [desempenho, setDesempenho] = useState<ResumoUso | null>(null)
  const carregarResumo = (): void => void window.api.getResumoMonitor().then(setDesempenho, () => undefined)
  // Duas visões da mesma escolha: a árvore (padrão, mais limpa) e o grafo. O grafo também dá à árvore
  // o título, o nível e o tipo de cada memória e os degraus que a descida não olhou.
  const [visao, setVisao] = useState<'arvore' | 'grafo'>('arvore')
  const [grafo, setGrafo] = useState<GrafoMonitor | null>(null)
  const [erroGrafo, setErroGrafo] = useState<string | null>(null)
  const carregarGrafo = (): void => {
    setErroGrafo(null)
    void window.api.getGrafoMonitor().then(setGrafo, (e: unknown) => setErroGrafo(e instanceof Error ? e.message : String(e)))
  }
  useEffect(carregarGrafo, [])
  useEffect(carregarResumo, [])

  useEffect(() => {
    let vivo = true
    void window.api.getMonitorMemorias().then((h) => vivo && setExecs((atual) => [...h, ...atual.filter((e) => e.origem === 'teste')]))
    let espera: ReturnType<typeof setTimeout> | undefined
    const parar = window.api.onMonitorMemorias((e) => {
      if (e.estado !== 'rodando') {
        clearTimeout(espera)
        espera = setTimeout(carregarResumo, 500)
      }
      setExecs((atual) => {
        const i = atual.findIndex((x) => x.id === e.id)
        if (i < 0) return [...atual, e]
        const copia = atual.slice()
        copia[i] = e
        return copia
      })
    })
    return () => {
      vivo = false
      clearTimeout(espera)
      parar()
    }
  }, [])

  const ordem = useMemo(() => [...execs].reverse(), [execs])
  const ultimaAoVivo = ordem.find((e) => e.origem !== 'teste')?.id ?? null
  const atualId = aoVivo && ultimaAoVivo ? ultimaAoVivo : sel ?? ordem[0]?.id ?? null
  const atual = execs.find((e) => e.id === atualId) ?? null
  const testes = execs.filter((e) => e.origem === 'teste')
  const placar = testes.length ? { certo: testes.filter((e) => acerto(e) === 'certo').length, errado: testes.filter((e) => acerto(e) === 'errado').length, ia: testes.filter((e) => acerto(e) === 'ia').length } : null

  const abrirRegistro = async (): Promise<void> => {
    setErro(null)
    try {
      const r = await window.api.abrirRegistroMonitor()
      if (!r) return
      setExecs((atual) => [...r, ...atual.filter((e) => e.origem !== 'teste')])
      setAoVivo(false)
      setSel(r[0]?.id ?? null)
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  const quadrosArvore = useMemo(() => (atual ? quadrosDaArvore(linhasDaArvore(atual, grafo)) : []), [atual, grafo])
  const quadrosGrafo = useMemo(() => (atual ? montarQuadros(atual, grafo) : []), [atual, grafo])
  const quadros = visao === 'arvore' ? quadrosArvore : quadrosGrafo
  // Execução nova (ou outra escolhida): a animação começa do início.
  useEffect(() => {
    setIdx(0)
    setTocando(true)
  }, [atualId])
  useEffect(() => {
    if (!tocando || idx >= quadros.length - 1) return
    const t = setTimeout(() => setIdx((i) => Math.min(i + 1, quadros.length - 1)), lento ? 2200 : 1000)
    return () => clearTimeout(t)
  }, [tocando, idx, quadros.length, lento])
  const quadro = quadros[Math.min(idx, Math.max(0, quadros.length - 1))] ?? null

  const esperadas = new Set(atual?.esperadas ?? [])
  const totalMs = atual?.msTotal ?? atual?.passos.at(-1)?.ms ?? 0
  return (
    <div className="mm" role="region" aria-label="Monitor de memórias">
      <aside className="mm-lista">
        <div className="mm-lista-topo">
          <label className="mm-vivo">
            <input type="checkbox" checked={aoVivo} onChange={(e) => setAoVivo(e.target.checked)} /> seguir ao vivo
          </label>
          <button type="button" className="mm-botao" onClick={() => void abrirRegistro()}>
            Abrir registro de teste
          </button>
        </div>
        {erro && <p className="mm-erro" role="alert">{erro}</p>}
        {placar && (
          <p className="mm-placar">
            Teste: <b className="mm-ok">{placar.certo} certas</b> · <b className="mm-bad">{placar.errado} erradas</b> · {placar.ia} para a IA
          </p>
        )}
        {!ordem.length && <p className="mm-muted mm-vazio">Mande uma mensagem numa conversa: a seleção de memórias aparece aqui, passo a passo.</p>}
        <ul>
          {ordem.map((e) => {
            const a = acerto(e)
            return (
              <li key={e.id}>
                <button type="button" className={`mm-item${e.id === atualId ? ' on' : ''}`} onClick={() => (setSel(e.id), setAoVivo(false))}>
                  <span className="mm-item-pedido">{e.pedido || '(vazio)'}</span>
                  <span className="mm-item-meta">
                    {e.origem === 'teste' ? 'teste' : new Date(e.em).toLocaleTimeString('pt-BR')} · {resumo(e)}
                    {e.msTotal != null && ` · ${segundos(e.msTotal)}`}
                    {a && <span className={`mm-tag mm-${a}`}>{a === 'certo' ? '✓' : a === 'errado' ? '✗' : 'IA'}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </aside>
      <section className="mm-centro">
        <PainelDesempenho resumo={desempenho} />
        {atual && (
          <div className="mm-achou" role="status">
            {atual.enviadas?.length ? (
              <>
                Achou {atual.enviadas.length} memória{atual.enviadas.length === 1 ? '' : 's'} em <b>{segundos(atual.msTotal ?? totalMs)}</b>
              </>
            ) : atual.estado === 'rodando' ? (
              'Procurando…'
            ) : (
              <>
                Nenhuma memória precisou entrar · <b>{segundos(atual.msTotal ?? totalMs)}</b>
              </>
            )}
            <span className="mm-visoes" role="tablist" aria-label="Visão">
              <button type="button" role="tab" aria-selected={visao === 'arvore'} className={`mm-botao${visao === 'arvore' ? ' on' : ''}`} onClick={() => (setVisao('arvore'), setIdx(0))}>
                Árvore
              </button>
              <button type="button" role="tab" aria-selected={visao === 'grafo'} className={`mm-botao${visao === 'grafo' ? ' on' : ''}`} onClick={() => (setVisao('grafo'), setIdx(0))}>
                Grafo
              </button>
            </span>
          </div>
        )}
        {visao === 'arvore' ? (
          <>
            <ArvoreDegraus execucao={atual} grafo={grafo} ate={Math.min(idx, Math.max(0, quadros.length - 1))} />
            <ProcessoSkillado convId={atual?.convId} />
          </>
        ) : grafo ? (
          <Suspense fallback={<p className="mm-muted mm-vazio">Carregando o grafo…</p>}>
            <GrafoSobDemanda grafo={grafo} quadro={quadrosGrafo[Math.min(idx, Math.max(0, quadrosGrafo.length - 1))] ?? null} />
          </Suspense>
        ) : (
          <p className={erroGrafo ? 'mm-erro' : 'mm-muted mm-vazio'} role={erroGrafo ? 'alert' : undefined}>
            {erroGrafo ? `Não deu para montar o grafo: ${erroGrafo}.` : 'Carregando o grafo das memórias…'}{' '}
            {erroGrafo && (
              <button type="button" className="mm-botao" onClick={carregarGrafo}>
                Tentar de novo
              </button>
            )}
          </p>
        )}
        <div className="mm-player" aria-label="Linha do tempo da busca">
          <button type="button" className="mm-botao" onClick={() => (idx >= quadros.length - 1 ? (setIdx(0), setTocando(true)) : setTocando(!tocando))} disabled={!quadros.length}>
            {idx >= quadros.length - 1 && quadros.length ? '↺ Repetir' : tocando ? '❚❚ Pausar' : '▶ Tocar'}
          </button>
          <button type="button" className="mm-botao" onClick={() => setLento(!lento)} aria-pressed={lento}>
            {lento ? 'Câmera lenta' : 'Velocidade normal'}
          </button>
          <div className="mm-etapas">
            {quadros.map((q, i) => (
              <button key={i} type="button" className={`mm-etapa${i === idx ? ' on' : i < idx ? ' feito' : ''}`} title={q.titulo} onClick={() => (setIdx(i), setTocando(false))}>
                <span className="mm-etapa-ms">{segundos(q.ms)}</span>
              </button>
            ))}
          </div>
          <span className="mm-quadro-titulo" aria-live="polite">{quadro?.titulo ?? ''}</span>
          <button type="button" className="mm-botao" onClick={() => setDetalhes(!detalhes)}>
            {detalhes ? 'Esconder detalhes' : 'Detalhes'}
          </button>
          {window.api.abrirMonitorNoNavegador && (
            <button type="button" className="mm-botao" onClick={() => void window.api.abrirMonitorNoNavegador?.()} title="Abre esta tela no navegador do PC (só nesta máquina)">
              Abrir no navegador
            </button>
          )}
          <AjudaMemorias className="mm-botao" />
          <LegendaArvore />
        </div>
      </section>
      {detalhes && (
      <section className="mm-detalhe">
        {!atual ? (
          <p className="mm-muted mm-vazio">Nenhuma seleção ainda.</p>
        ) : (
          <>
            <header className="mm-cab">
              <p className="mm-pedido">“{atual.pedido}”</p>
              <p className="mm-muted">
                {atual.origem === 'subagente' ? 'tarefa de subagente' : atual.origem === 'teste' ? 'pergunta de teste' : 'mensagem'}
                {atual.temConversa ? ' · com conversa antes' : ' · sem conversa antes'} · <IconClock size={12} /> {segundos(totalMs)} no total
              </p>
            </header>
            <h3 className="mm-h">
              <IconBrain size={14} /> Árvore em degraus {atual.origem !== 'teste' && atual.arvore && (
                <span className={atual.ia ? 'mm-muted' : 'mm-ok'}>{atual.ia ? '· passou para a IA' : atual.estado === 'pronto' ? '· decidiu sozinha' : ''}</span>
              )}
            </h3>
            <ol className="mm-passos">
              {atual.passos.map((p, i) => (
                <Passo key={i} p={p} esperadas={esperadas} />
              ))}
              {atual.estado === 'rodando' && <li className="mm-passo mm-rodando">…</li>}
            </ol>
            {atual.ia && (
              <>
                <h3 className="mm-h">IA ({atual.ia.modelo})</h3>
                <p>
                  Viu {atual.ia.candidatas.length} candidatas e escolheu{' '}
                  <b>{atual.ia.escolhidas == null ? 'nada (sem resposta)' : atual.ia.escolhidas.length ? atual.ia.escolhidas.map(nomeMemoria).join(', ') : 'nenhuma'}</b>{' '}
                  <span className="mm-muted">· {segundos(atual.ia.ms)}</span>
                </p>
              </>
            )}
            <h3 className="mm-h">Entrou no prompt</h3>
            <p>
              {atual.enviadas == null ? (
                <span className="mm-muted">
                  {atual.estado === 'erro'
                    ? atual.erro ?? 'sem decisão'
                    : atual.origem === 'teste'
                      ? 'iria para a IA'
                      : atual.estado === 'pronto'
                        ? 'a IA não respondeu: o app usou o seletor antigo'
                        : 'aguardando'}
                </span>
              ) : atual.enviadas.length ? (
                atual.enviadas.map((id) => (
                  <span key={id} className={`mm-chip${esperadas.has(id) ? ' mm-certa' : ''}`} title={id}>
                    {nomeMemoria(id)}
                  </span>
                ))
              ) : (
                <b>sem injeção de memória</b>
              )}
            </p>
            {atual.esperadas && (
              <p className="mm-muted">
                Resposta certa: {atual.esperadas.length ? atual.esperadas.map(nomeMemoria).join(', ') : 'sem injeção'}
              </p>
            )}
          </>
        )}
      </section>
      )}
    </div>
  )
}
