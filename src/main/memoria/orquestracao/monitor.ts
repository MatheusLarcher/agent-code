/**
 * Monitor de memórias (D73): guarda as últimas seleções e avisa quem ouve a cada passo, para a
 * tela acompanhar ao vivo. Com `gravarEm`, cada execução terminada vai para um arquivo desta
 * máquina (o histórico sobrevive ao reinício); nada sai da máquina. O texto da mensagem é gravado
 * com segredos tapados (redactMemorySecrets) e cortado em 400 caracteres.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { MONITOR_MAX_EXECUCOES, type ExecucaoMonitor, type PassoMonitor } from '../../../shared/monitorMemorias'
import { redactMemorySecrets } from '../../memoryIndex'

const LIMITE_BYTES = 5 * 1024 * 1024
let arquivo: string | null = null

/** Liga o histórico em disco e carrega as últimas execuções gravadas. Nunca lança. */
export function gravarHistoricoEm(caminho: string): void {
  arquivo = caminho
  try {
    if (!existsSync(caminho)) return
    const linhas = readFileSync(caminho, 'utf8').trim().split('\n').slice(-MONITOR_MAX_EXECUCOES)
    for (const l of linhas) {
      try {
        const e = JSON.parse(l) as ExecucaoMonitor
        if (e?.id && Array.isArray(e.passos) && !execucoes.some((x) => x.id === e.id)) execucoes.push(e)
      } catch {
        // linha quebrada: ignora
      }
    }
  } catch {
    // sem histórico anterior: segue vazio
  }
}

function gravar(e: ExecucaoMonitor): void {
  if (!arquivo || e.estado === 'rodando') return
  try {
    if (!existsSync(dirname(arquivo))) mkdirSync(dirname(arquivo), { recursive: true })
    if (existsSync(arquivo) && statSync(arquivo).size > LIMITE_BYTES) renameSync(arquivo, `${arquivo}.1`)
    appendFileSync(arquivo, JSON.stringify(e) + '\n')
  } catch {
    // gravar o histórico nunca derruba a seleção
  }
}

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
  iniciar(pedido: string, origem: ExecucaoMonitor['origem'], temConversa: boolean, convId?: string): string {
    const e: ExecucaoMonitor = { id: `m${Date.now().toString(36)}-${++seq}`, em: new Date().toISOString(), origem, pedido: redactMemorySecrets(pedido.slice(0, 400)), temConversa, estado: 'rodando', passos: [], ...(convId ? { convId } : {}) }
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
    const terminou = e.estado === 'rodando' && campos.estado !== undefined && campos.estado !== 'rodando'
    Object.assign(e, campos)
    avisar(e)
    if (terminou) gravar(e)
  },
  historico(): ExecucaoMonitor[] {
    return structuredClone(execucoes)
  },
  ouvir(o: Ouvinte): () => void {
    ouvintes.add(o)
    return () => void ouvintes.delete(o)
  }
}
