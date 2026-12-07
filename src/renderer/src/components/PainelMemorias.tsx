/**
 * Painel "Memórias" fixo no fundo da barra lateral: a árvore em degraus em miniatura, no mesmo
 * desenho da aba Memórias (ArvoreDegraus). Um fio vertical com um nó por passo: os passos já feitos
 * ficam acima, apagados; o atual acende embaixo (a linha antiga sai para cima, a nova entra por
 * baixo); no fim, as memórias que entraram aparecem com a mente na cor do tipo, o símbolo do nível
 * e a nota.
 */
import { useEffect, useRef, useState } from 'react'
import { GRUPOS_MEMORIA, NIVEIS_MEMORIA } from '@shared/monitorMemorias'
import { useBuscaAtual, useGrafoSobDemanda, useUltimaExecucao } from './buscaAoVivo'
import { linhasDaArvore, segundos, type Etiqueta, type LinhaArvore } from '../monitorMemorias/arvore'
import { IconBrain, IconChat, IconCheckCircle, IconGrafo, IconKey, IconSparkStar, IconWarning, IconZap } from './Icons'

interface Linha {
  key: number
  conv?: string
  texto: string
  tipo: LinhaArvore['tipo'] | 'parado' | 'erro'
  ms?: number | null
}

const PARADO: Linha = { key: 0, texto: 'aguardando uma mensagem', tipo: 'parado' }
/** Passos já feitos que ficam visíveis acima do atual. */
const RASTRO = 3
/** Memórias mostradas no fim (o resto vira "+N"). */
const CHIPS = 3

function Icone({ tipo }: { tipo: Linha['tipo'] }): JSX.Element {
  const p = { size: 13, 'aria-hidden': true } as const
  switch (tipo) {
    case 'mensagem':
      return <IconChat {...p} />
    case 'palavras':
      return <IconKey {...p} />
    case 'tema':
    case 'degrau':
      return <IconGrafo {...p} />
    case 'decisao':
      return <IconZap {...p} />
    case 'ia':
      return <IconSparkStar {...p} />
    case 'prompt':
      return <IconCheckCircle {...p} />
    case 'erro':
      return <IconWarning {...p} />
    default:
      return <IconBrain {...p} />
  }
}

/** O nome curto do passo, para o rastro (o atual usa a frase da busca). */
function rotulo(l: LinhaArvore): string {
  if (l.tipo === 'tema') {
    const tema = l.etiquetas.find((e) => e.escolhida)?.nome.split(' · ')[0]
    return tema ? `tema ${tema}` : 'sem tema'
  }
  if (l.tipo === 'degrau') return l.titulo
  if (l.tipo === 'palavras') return l.texto ?? 'palavras-chave'
  if (l.tipo === 'decisao') return l.texto?.includes('IA') ? 'chamou a IA' : 'decidiu sozinho'
  if (l.tipo === 'ia') return 'IA escolheu'
  return l.titulo
}

/** O aviso do memorista: "Nova memória: X", "Memória atualizada: X" ou "3 memórias gravadas: X, Y…". */
export function avisoDeMemoria(salvas: readonly { titulo: string; nova: boolean }[]): string {
  if (salvas.length === 1) return `${salvas[0].nova ? 'Nova memória' : 'Memória atualizada'}: ${salvas[0].titulo}`
  const nomes = salvas.slice(0, 2).map((m) => m.titulo).join(', ')
  return `${salvas.length} memórias gravadas: ${nomes}${salvas.length > 2 ? '…' : ''}`
}

/** O caminho até a memória: cada passo da busca e, onde ela foi avaliada, a nota que tirou. */
function CaminhoAteMemoria({ id, linhas }: { id: string; linhas: readonly LinhaArvore[] }): JSX.Element {
  return (
    <div className="mem-caminho" role="tooltip">
      <span className="mem-caminho-titulo">Como chegou nesta memória</span>
      <ol>
        {linhas.map((l) => {
          const aqui = l.etiquetas.find((x) => x.id === id)
          return (
            <li key={l.chave} className={aqui ? 'mem-caminho-passo aqui' : 'mem-caminho-passo'}>
              <span className={`mem-no mem-no-${l.tipo}`}>
                <Icone tipo={l.tipo} />
              </span>
              <span className="mem-caminho-texto">{l.tipo === 'prompt' ? 'entrou na mensagem' : rotulo(l)}</span>
              {aqui?.chance !== undefined && <b>{aqui.chance.toFixed(2).replace('.', ',')}</b>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function Chip({ e, linhas }: { e: Etiqueta; linhas: readonly LinhaArvore[] }): JSX.Element {
  const grupo = e.grupo ? GRUPOS_MEMORIA[e.grupo] : undefined
  const nivel = e.nivel ? NIVEIS_MEMORIA[e.nivel] : undefined
  return (
    <li className={e.escolhida ? 'mem-chip escolhida' : 'mem-chip'} tabIndex={0} aria-label={[e.nome, grupo?.nome, nivel?.nome].filter(Boolean).join(' · ')}>
      <IconBrain size={12} style={{ color: grupo?.cor }} aria-label={grupo?.nome ?? 'memória'} />
      {nivel && (
        <span className="mem-chip-nivel" style={{ color: nivel.cor }} aria-label={`nível ${nivel.nome}`}>
          {nivel.simbolo}
        </span>
      )}
      <span className="mem-chip-nome">{e.nome}</span>
      {e.chance !== undefined && <b>{e.chance.toFixed(2).replace('.', ',')}</b>}
      {linhas.length > 0 && <CaminhoAteMemoria id={e.id} linhas={linhas} />}
    </li>
  )
}

export function PainelMemorias({ titulos }: { titulos: Map<string, string> }): JSX.Element {
  const atual = useBuscaAtual()
  const exec = useUltimaExecucao()
  const grafo = useGrafoSobDemanda(exec !== null)
  // Sem busca em andamento, a última que terminou continua à mostra: dá tempo de passar o mouse nas memórias.
  const daBusca = exec && (atual ? exec.convId === atual.convId : exec.estado === 'pronto') ? exec : null
  const linhas = daBusca ? linhasDaArvore(daBusca, grafo).filter((l) => l.tipo !== 'mensagem' && l.estado !== 'pulado') : []
  const ultima = linhas.at(-1)

  const linha: Linha = atual
    ? {
        key: atual.id,
        conv: titulos.get(atual.convId),
        texto: atual.texto,
        tipo: daBusca?.estado === 'erro' ? 'erro' : daBusca && daBusca.estado !== 'rodando' ? 'prompt' : (ultima?.tipo ?? 'mensagem'),
        ms: daBusca && daBusca.estado !== 'rodando' ? (daBusca.msTotal ?? null) : (ultima?.ms ?? null)
      }
    : PARADO
  const anterior = useRef(linha)
  const [saindo, setSaindo] = useState<Linha | null>(null)
  useEffect(() => {
    if (anterior.current.key === linha.key) return
    setSaindo(anterior.current)
    anterior.current = linha
  }, [linha])

  // Rastro: os passos antes do atual. Chips: as que entraram (fim) ou as melhores do degrau que parou.
  const terminou = daBusca !== null && daBusca.estado !== 'rodando'
  const rastro = !atual ? [] : linhas.filter((l) => l.tipo !== 'prompt').slice(terminou ? -RASTRO : -RASTRO - 1, terminou ? undefined : -1)
  const fonte = terminou ? linhas.find((l) => l.tipo === 'prompt') : ultima?.estado === 'parou' ? ultima : undefined
  // A nota de cada memória vem do degrau onde ela foi avaliada (a linha do fim não traz nota).
  const notas = new Map(linhas.flatMap((l) => l.etiquetas.filter((e) => e.chance !== undefined).map((e) => [e.id, e.chance] as const)))
  const chips = (fonte?.etiquetas ?? [])
    .filter((e) => terminou || e.avaliada)
    .map((e) => (e.chance === undefined && notas.has(e.id) ? { ...e, chance: notas.get(e.id) } : e))
    .sort((a, b) => (b.chance ?? 0) - (a.chance ?? 0))

  const conteudo = (l: Linha): JSX.Element => (
    <>
      <span className={`mem-no mem-no-${l.tipo}`}>
        <Icone tipo={l.tipo} />
      </span>
      <span className={l.tipo === 'parado' ? 'mem-passo-texto parado' : 'mem-passo-texto'}>{l.texto}</span>
      {l.ms != null && l.ms > 0 && <span className="mem-ms">{segundos(l.ms)}</span>}
    </>
  )

  return (
    <section className={atual ? 'side-memorias ativa' : 'side-memorias'}>
      <div className="side-memorias-head">
        <IconBrain size={13} className="side-memorias-ic" aria-hidden="true" />
        <span className="side-section-title">Memórias</span>
        {linha.conv && <span className="mem-passo-conv">{linha.conv}</span>}
        {atual && !terminou && <span className="side-memorias-ponto" aria-hidden="true" />}
      </div>
      {rastro.length > 0 && (
        <ol className="mem-fio" aria-label="Passos já feitos">
          {rastro.map((l) => (
            <li key={l.chave} className={l.estado === 'parou' ? 'mem-rastro parou' : 'mem-rastro'}>
              <span className={`mem-no mem-no-${l.tipo}`}>
                <Icone tipo={l.tipo} />
              </span>
              <span className="mem-rastro-texto">{rotulo(l)}</span>
            </li>
          ))}
        </ol>
      )}
      <div className={rastro.length ? 'side-memorias-linha com-fio' : 'side-memorias-linha'} aria-live="polite">
        {saindo && (
          <div key={`s${saindo.key}`} className="mem-passo sai" aria-hidden="true" onAnimationEnd={() => setSaindo(null)}>
            {conteudo(saindo)}
          </div>
        )}
        <div key={linha.key} className={`mem-passo entra mem-passo-${linha.tipo}`}>
          {conteudo(linha)}
        </div>
      </div>
      {chips.length > 0 && (
        <ul className="mem-chips" aria-label={terminou ? (atual ? 'Memórias que entraram' : 'Memórias que entraram na última busca') : 'Melhores deste nível'}>
          {chips.slice(0, CHIPS).map((e) => (
            <Chip key={e.id} e={e} linhas={linhas} />
          ))}
          {chips.length > CHIPS && <li className="mem-chip-mais">+{chips.length - CHIPS}</li>}
        </ul>
      )}
    </section>
  )
}
