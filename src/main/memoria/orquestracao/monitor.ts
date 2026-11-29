/**
 * Monitor de memórias (D73): guarda as últimas seleções e avisa quem ouve a cada passo, para a
 * tela acompanhar ao vivo. Só memória do processo; nada vai para o disco nem para fora da máquina.
 */
import { MONITOR_MAX_EXECUCOES, type ExecucaoMonitor, type PassoMonitor } from '../../../shared/monitorMemorias'

type Ouvinte = (e: ExecucaoMonitor) => void
const execucoes: ExecucaoMonitor[] = []
const ouvintes = new Set<Ouvinte>()
let seq = 0

function avisar(e: ExecucaoMonitor): void {
  const copia = structuredClone(e)
  for (const o of ouvintes) {
    try {
      o(copia)
    } catch {
      // um ouvinte com defeito não derruba a seleção de memórias
    }
  }
}

function achar(id: string): ExecucaoMonitor | undefined {
  return execucoes.find((e) => e.id === id)
}

export const monitorMemorias = {
  iniciar(pedido: string, origem: ExecucaoMonitor['origem'], temConversa: boolean): string {
    const e: ExecucaoMonitor = { id: `m${Date.now().toString(36)}-${++seq}`, em: new Date().toISOString(), origem, pedido: pedido.slice(0, 400), temConversa, estado: 'rodando', passos: [] }
    execucoes.push(e)
    if (execucoes.length > MONITOR_MAX_EXECUCOES) execucoes.splice(0, execucoes.length - MONITOR_MAX_EXECUCOES)
    avisar(e)
    return e.id
  },
  passo(id: string, p: PassoMonitor): void {
    const e = achar(id)
    if (!e) return
    e.passos.push(p)
    avisar(e)
  },
  atualizar(id: string, campos: Partial<Omit<ExecucaoMonitor, 'id' | 'em' | 'passos'>>): void {
    const e = achar(id)
    if (!e) return
    Object.assign(e, campos)
    avisar(e)
  },
  historico(): ExecucaoMonitor[] {
    return structuredClone(execucoes)
  },
  ouvir(o: Ouvinte): () => void {
    ouvintes.add(o)
    return () => void ouvintes.delete(o)
  }
}
