/**
 * O passo atual da busca de memórias, ao vivo, para o painel "Memórias" fixo no fundo da barra
 * lateral (pedido do usuário, 30/11: no lugar da linha embaixo do nome da conversa; uma linha só, que é
 * substituída com transição). Os passos vêm do mesmo canal do Monitor de memórias; terminada a busca,
 * o resultado fica alguns segundos e o painel volta a "aguardando".
 */
import { useEffect, useState } from 'react'
import type { ExecucaoMonitor, GrafoMonitor } from '@shared/monitorMemorias'

/** Quanto tempo o resultado ("achou 2 memórias") fica no painel depois da busca. */
export const BUSCA_RESULTADO_MS = 6_000

export interface PassoBusca {
  /** Muda a cada passo novo: é a chave da transição. */
  id: number
  convId: string
  texto: string
}

const DEGRAU: Record<string, string> = {
  'observacao-fast': 'observações e recentes',
  curto: 'nível curto (até 7 dias)',
  medio: 'nível médio (até 60 dias)',
  longo: 'nível longo',
  geral: 'regras gerais'
}

/** A frase do passo em que a busca está (ou do resultado, se terminou). */
export function passoDaBusca(e: ExecucaoMonitor): string {
  if (e.estado === 'erro') return 'a busca falhou'
  if (e.estado !== 'rodando') {
    const n = e.enviadas?.length ?? 0
    return n ? `achou ${n} ${n === 1 ? 'memória' : 'memórias'}` : 'nenhuma precisou entrar'
  }
  if (e.ia) return `a IA está escolhendo entre ${e.ia.candidatas.length}`
  const p = e.passos.at(-1)
  if (!p) return 'começando a busca'
  const d = p.dados
  if (p.etapa === 'palavras-chave') return 'lendo as palavras-chave'
  if (p.etapa === 'tema') return d.tema ? `tema ${String(d.tema)}` : 'procurando o tema'
  if (p.etapa === 'degrau') return `olhando ${DEGRAU[String(d.degrau)] ?? String(d.degrau)}`
  if (p.etapa === 'decisao') return d.precisaIA ? 'nada forte, chamando a IA' : 'decidiu sozinho'
  return 'procurando'
}

/** O passo mais recente de qualquer conversa (só buscas de mensagem); null quando não há busca. */
export function useBuscaAtual(): PassoBusca | null {
  const [atual, setAtual] = useState<PassoBusca | null>(null)
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.onMonitorMemorias !== 'function') return
    let seq = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const parar = api.onMonitorMemorias((e) => {
      if (!e.convId || e.origem !== 'mensagem') return
      const texto = passoDaBusca(e)
      const conv = e.convId
      clearTimeout(timer)
      // Passo repetido não gera transição.
      setAtual((a) => (a && a.convId === conv && a.texto === texto ? a : { id: ++seq, convId: conv, texto }))
      if (e.estado !== 'rodando') timer = setTimeout(() => setAtual(null), BUSCA_RESULTADO_MS)
    })
    return () => {
      parar()
      clearTimeout(timer)
    }
  }, [])
  return atual
}

/** A execução mais recente (só buscas de mensagem), para o painel desenhar a mini-árvore. */
export function useUltimaExecucao(): ExecucaoMonitor | null {
  const [exec, setExec] = useState<ExecucaoMonitor | null>(null)
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.onMonitorMemorias !== 'function') return
    return api.onMonitorMemorias((e) => {
      if (e.convId && e.origem === 'mensagem') setExec(e)
    })
  }, [])
  return exec
}

let grafoCache: Promise<GrafoMonitor | null> | null = null
/** O grafo (títulos, tipo e nível das memórias), pedido uma vez só quando a primeira busca aparece. */
export function useGrafoSobDemanda(ativo: boolean): GrafoMonitor | null {
  const [grafo, setGrafo] = useState<GrafoMonitor | null>(null)
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (!ativo || typeof api?.getGrafoMonitor !== 'function') return
    let vivo = true
    grafoCache ??= api.getGrafoMonitor().catch(() => null)
    void grafoCache.then((g) => vivo && setGrafo(g))
    return () => {
      vivo = false
    }
  }, [ativo])
  return grafo
}
