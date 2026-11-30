/**
 * A busca de memórias, simplificada, embaixo de cada mensagem da conversa (pedido do Erick: ver
 * rapidamente, sem ir à aba Memórias). Uma linha — quanto levou, o tema e quem decidiu — e "ver
 * busca" abre os degraus olhados com as memórias melhores de cada um. Os dados são os mesmos do
 * Monitor (execuções com o `convId` desta conversa).
 */
import { useEffect, useMemo, useState } from 'react'
import { NIVEIS_MEMORIA, type ExecucaoMonitor } from '@shared/monitorMemorias'
import { linhasDaArvore, nomeDaMemoria, segundos } from '../monitorMemorias/arvore'
import { IconGrafo } from './Icons'

const chave = (t: string): string => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120)

/** As buscas desta conversa (histórico + ao vivo) e como achar a de uma mensagem pelo texto. */
export function useBuscasDaConversa(convId: string | null | undefined): (texto: string) => ExecucaoMonitor | undefined {
  const [execs, setExecs] = useState<ExecucaoMonitor[]>([])
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!convId || typeof api?.getMonitorMemorias !== 'function' || typeof api.onMonitorMemorias !== 'function') return
    let vivo = true
    const desta = (e: ExecucaoMonitor): boolean => e.convId === convId && e.origem === 'mensagem'
    void api.getMonitorMemorias().then((h) => vivo && setExecs(h.filter(desta)), () => undefined)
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
  const porTexto = useMemo(() => {
    const m = new Map<string, ExecucaoMonitor>()
    for (const e of execs) m.set(chave(e.pedido), e) // a mais recente com o mesmo texto vence
    return m
  }, [execs])
  return (texto: string) => porTexto.get(chave(texto))
}

export function BuscaResumida({ execucao }: { execucao: ExecucaoMonitor | undefined }): JSX.Element | null {
  const [aberta, setAberta] = useState(false)
  if (!execucao) return null
  const e = execucao
  const n = e.enviadas?.length ?? 0
  const tempo = segundos(e.msTotal)
  const parou = e.arvore?.parouEm
  const quem = e.estado === 'rodando' ? 'procurando…' : e.ia ? 'a IA decidiu' : parou ? `decidiu sozinho (${parou === 'observacao-fast' ? 'observações' : parou})` : ''
  const resumo = e.estado === 'rodando' ? 'Procurando memórias…' : n ? `Achou ${n} memória${n === 1 ? '' : 's'} em ${tempo}` : `Nenhuma memória precisou entrar · ${tempo}`
  const linhas = aberta ? linhasDaArvore(e) : []
  return (
    <div className="chat-busca">
      <button type="button" className="chat-busca-linha" aria-expanded={aberta} onClick={() => setAberta((v) => !v)}>
        <IconGrafo size={13} />
        <span>
          {resumo}
          {e.arvore?.tema && <> · tema {e.arvore.tema}</>}
          {quem && <> · {quem}</>}
        </span>
        <small>{aberta ? 'esconder busca' : 'ver busca'}</small>
      </button>
      {aberta && (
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
      )}
    </div>
  )
}
