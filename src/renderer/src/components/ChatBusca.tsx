/**
 * A busca de memórias de cada mensagem da conversa (pedido do usuário: ver rapidamente, sem ir à aba
 * Memórias). Os dados são os mesmos do Monitor: as execuções com o `convId` desta conversa, lidas
 * do disco (todas as da conversa, não só as últimas do app — 30/11).
 *
 * Quem mostra é o bloco de memórias da mensagem (ChatMemories.tsx): a linha "Achou N memórias…",
 * o caminho até cada memória (ao passar o mouse) e os degraus ("ver busca").
 */
import { useEffect, useMemo, useState } from 'react'
import { NIVEIS_MEMORIA, type ExecucaoMonitor } from '@shared/monitorMemorias'
import { linhasDaArvore, nomeDaMemoria, segundos } from '../monitorMemorias/arvore'

const chave = (t: string): string => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120)
const mesmo = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()

/**
 * A busca de cada mensagem do usuário, por id da mensagem. A busca guarda o texto do pedido, não o
 * id: casa pelo texto e, quando o mesmo texto aparece mais de uma vez ("continua"), de trás para a
 * frente — a última mensagem com o texto fica com a última busca dele. De trás para a frente porque
 * a lista pode estar mostrando só as mensagens mais novas.
 * ponytail: uma mensagem sem busca (seletor desligado, erro) desalinha as repetidas anteriores dela; ligar a busca ao id da mensagem resolve.
 */
export function useBuscasDaConversa(convId: string | null | undefined, usuarios: ReadonlyArray<{ id: string; text: string }>): Map<string, ExecucaoMonitor> {
  const [execs, setExecs] = useState<ExecucaoMonitor[]>([])
  useEffect(() => {
    setExecs([])
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!convId || typeof api?.getMonitorMemorias !== 'function' || typeof api.onMonitorMemorias !== 'function') return
    let vivo = true
    const desta = (e: ExecucaoMonitor): boolean => e.convId === convId && e.origem === 'mensagem'
    void api.getMonitorMemorias(convId).then((h) => vivo && setExecs(h.filter(desta)), () => undefined)
    const parar = api.onMonitorMemorias((e) => {
      if (!desta(e)) return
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
      parar()
    }
  }, [convId])
  const usuariosKey = usuarios.map((u) => `${u.id}\u0000${chave(u.text)}`).join('\u0001')
  return useMemo(() => {
    const porTexto = new Map<string, ExecucaoMonitor[]>()
    for (const e of execs) {
      const k = chave(e.pedido)
      porTexto.set(k, [...(porTexto.get(k) ?? []), e])
    }
    const out = new Map<string, ExecucaoMonitor>()
    for (const u of [...usuarios].reverse()) {
      const fila = porTexto.get(chave(u.text))
      const e = fila?.pop()
      if (e) out.set(u.id, e)
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [execs, usuariosKey])
}

/** A linha da busca: "Achou 2 memórias em < 1 seg · tema 2d · decidiu sozinho (curto)". */
export function resumoDaBusca(e: ExecucaoMonitor): string {
  const n = e.enviadas?.length ?? 0
  const tempo = segundos(e.msTotal)
  const parou = e.arvore?.parouEm
  const quem = e.estado === 'rodando' ? 'procurando…' : e.ia ? 'a IA decidiu' : parou ? `decidiu sozinho (${parou === 'observacao-fast' ? 'observações' : parou})` : ''
  const inicio = e.estado === 'rodando' ? 'Procurando memórias…' : n ? `Achou ${n} memória${n === 1 ? '' : 's'} em ${tempo}` : `Nenhuma memória precisou entrar · ${tempo}`
  return [inicio, e.arvore?.tema ? `tema ${e.arvore.tema}` : '', quem].filter(Boolean).join(' · ')
}

/** Uma etapa da árvore até a memória, para o balão. `destaque`: a etapa em que ESTA memória aparece. */
export interface EtapaDaMemoria {
  titulo: string
  texto: string
  /** Quando a etapa terminou, desde o início da busca (como no Monitor). */
  tempo: string
  destaque?: boolean
}

/**
 * As etapas da árvore de decisão até a memória (pedido do usuário, 30/11: "era as etapas da árvore"):
 * palavras-chave → tema → cada degrau olhado (com a chance desta memória onde ela aparece) →
 * decisão → IA (se houve) → entrou no prompt, com o tempo de cada uma. null quando a busca não
 * trouxe a memória (o agente a leu por conta própria durante a resposta).
 */
export function etapasDaMemoria(e: ExecucaoMonitor, relPath: string): EtapaDaMemoria[] | null {
  if (!(e.enviadas ?? []).some((id) => mesmo(id, relPath))) return null
  const out: EtapaDaMemoria[] = []
  for (const l of linhasDaArvore(e)) {
    const tempo = segundos(l.ms)
    if (l.tipo === 'palavras' || l.tipo === 'tema' || l.tipo === 'decisao') out.push({ titulo: l.titulo, texto: l.texto ?? '', tempo })
    else if (l.tipo === 'degrau' && l.estado !== 'pulado') {
      const x = l.etiquetas.find((et) => mesmo(et.id, relPath))
      if (x?.chance !== undefined) {
        const chance = x.chance.toFixed(2).replace('.', ',')
        out.push({ titulo: l.titulo, texto: `esta memória: chance ${chance}${l.estado === 'parou' ? ' — com certeza, parou aqui' : ''}`, tempo, destaque: true })
      } else if (l.estado !== 'vazio') out.push({ titulo: l.titulo, texto: l.texto ?? '', tempo })
    } else if (l.tipo === 'ia' && e.ia) {
      const escolheu = !!e.ia.escolhidas?.some((id) => mesmo(id, relPath))
      out.push({ titulo: l.titulo, texto: escolheu ? `escolheu esta entre ${e.ia.candidatas.length} candidatas` : l.texto ?? '', tempo, destaque: escolheu })
    } else if (l.tipo === 'prompt') out.push({ titulo: 'Entrou no prompt', texto: '', tempo })
  }
  return out
}

/** Os degraus olhados, com as melhores memórias de cada um ("ver busca"). */
export function DegrausDaBusca({ execucao: e }: { execucao: ExecucaoMonitor }): JSX.Element {
  const linhas = linhasDaArvore(e)
  return (
    <ol className="chat-busca-degraus">
      {linhas
        .filter((l) => l.tipo === 'tema' || (l.tipo === 'degrau' && l.estado !== 'pulado' && l.estado !== 'vazio') || l.tipo === 'ia' || l.tipo === 'prompt')
        .map((l) => {
          const nivel = l.tipo === 'degrau' ? NIVEIS_MEMORIA[l.chave.replace('degrau-', '').replace('observacao-fast', 'observacao')] : undefined
          const etiquetas = l.tipo === 'degrau' ? l.etiquetas.filter((x) => x.chance !== undefined).slice(0, 3) : l.tipo === 'ia' ? l.etiquetas.filter((x) => x.escolhida) : l.tipo === 'tema' ? [] : l.etiquetas
          return (
            <li key={l.chave} className={l.estado === 'parou' ? 'parou' : undefined}>
              {nivel && <span style={{ color: nivel.cor }}>{nivel.simbolo} </span>}
              <strong>{l.titulo}</strong>
              {l.texto && <span className="chat-busca-texto"> {l.texto}</span>}
              {etiquetas.length > 0 && (
                <span className="chat-busca-chips">
                  {etiquetas.map((x) => (
                    <span key={x.id} className={x.escolhida ? 'escolhida' : undefined} title={x.id}>
                      {x.nome || nomeDaMemoria(x.id)}
                      {x.chance !== undefined && ` ${x.chance.toFixed(2).replace('.', ',')}`}
                    </span>
                  ))}
                </span>
              )}
            </li>
          )
        })}
    </ol>
  )
}
