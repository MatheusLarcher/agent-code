/**
 * O passo atual da busca de memórias de cada conversa, ao vivo, para a linha embaixo do nome dela na
 * barra lateral (pedido do Erick, 30/11: "uma referência do que ele está fazendo"). Os passos vêm do
 * mesmo canal do Monitor de memórias; terminada a busca, a linha mostra o resultado por alguns
 * segundos e some.
 */
import { useEffect, useState } from 'react'
import type { ExecucaoMonitor } from '@shared/monitorMemorias'

/** Quanto tempo o resultado ("achou 2 memórias") fica embaixo da conversa depois da busca. */
export const BUSCA_RESULTADO_MS = 6_000

const DEGRAU: Record<string, string> = {
  'observacao-fast': 'observações e recentes',
  curto: 'nível curto (até 7 dias)',
  medio: 'nível médio (até 60 dias)',
  longo: 'nível longo',
  geral: 'regras gerais'
}

/** A frase do passo em que a busca está (ou do resultado, se terminou). */
export function passoDaBusca(e: ExecucaoMonitor): string {
  if (e.estado === 'erro') return 'Memórias: a busca falhou'
  if (e.estado !== 'rodando') {
    const n = e.enviadas?.length ?? 0
    return n ? `Memórias: achou ${n} ${n === 1 ? 'memória' : 'memórias'}` : 'Memórias: nenhuma precisou entrar'
  }
  if (e.ia) return `Memórias: a IA está escolhendo entre ${e.ia.candidatas.length}`
  const p = e.passos.at(-1)
  if (!p) return 'Memórias: começando a busca'
  const d = p.dados
  if (p.etapa === 'palavras-chave') return 'Memórias: lendo as palavras-chave'
  if (p.etapa === 'tema') return d.tema ? `Memórias: tema ${String(d.tema)}` : 'Memórias: procurando o tema'
  if (p.etapa === 'degrau') return `Memórias: olhando ${DEGRAU[String(d.degrau)] ?? String(d.degrau)}`
  if (p.etapa === 'decisao') return d.precisaIA ? 'Memórias: nada forte, chamando a IA' : 'Memórias: decidiu sozinho'
  return 'Memórias: procurando'
}

/** convId → a frase do passo atual (só das buscas de mensagem). */
export function useBuscasAoVivo(): Map<string, string> {
  const [passos, setPassos] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    const api = typeof window !== 'undefined' ? window.api : undefined
    if (typeof api?.onMonitorMemorias !== 'function') return
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const parar = api.onMonitorMemorias((e) => {
      if (!e.convId || e.origem !== 'mensagem') return
      const conv = e.convId
      clearTimeout(timers.get(conv))
      setPassos((m) => new Map(m).set(conv, passoDaBusca(e)))
      if (e.estado !== 'rodando') {
        timers.set(conv, setTimeout(() => setPassos((m) => {
          const n = new Map(m)
          n.delete(conv)
          return n
        }), BUSCA_RESULTADO_MS))
      }
    })
    return () => {
      parar()
      for (const t of timers.values()) clearTimeout(t)
    }
  }, [])
  return passos
}
