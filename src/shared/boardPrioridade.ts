/**
 * Prioridade dos cartões abertos pelo WSJF (Weighted Shortest Job First, do SAFe — 30/11): o custo de
 * esperar (valor + urgência + risco) dividido pelo tamanho. Matemática sobre o que o quadro já sabe,
 * sem IA. Nota maior = fazer antes. Cada parte vem com o porquê, para a prioridade se explicar.
 */
import { boardItemAwaitsUser, boardItemStatus, boardItemTitle, type BoardItem } from './ipc'

export interface PrioridadeWsjf {
  nota: number
  valor: number
  urgencia: number
  risco: number
  tamanho: number
  /** A frase do porquê (tooltip). */
  porque: string
}

const DIA_MS = 24 * 60 * 60_000
const RISCO = /(seguran|senha|backup|produ[cç][aã]o|chave|token|vazad|exposta|credencia|cobran[cç]a)/i
const AGUARDANDO_AUTORIZACAO = 'aguardando autorização do usuário'

export function prioridadeWsjf(item: BoardItem, o: { agora: number; filhos?: number; atrasado?: boolean }): PrioridadeWsjf | null {
  const status = boardItemStatus(item)
  if (item.dismissedAt !== null || (status !== 'pending' && status !== 'in_progress')) return null
  const sugestao = (item.poReason ?? '').startsWith(AGUARDANDO_AUTORIZACAO)
  const valor = sugestao ? 2 : item.origin === 'po' ? 4 : 3
  const dias = Math.max(0, Math.floor((o.agora - Date.parse(item.updatedAt)) / DIA_MS))
  const espera = boardItemAwaitsUser(item)
  const urgencia = 1 + Math.min(4, Math.floor(dias / 2)) + (o.atrasado ? 3 : 0) + (espera ? 1 : 0)
  const risco = RISCO.test(`${boardItemTitle(item)} ${item.poNote ?? ''}`) ? 3 : 1
  const tamanho = 1 + Math.min(8, o.filhos ?? 0)
  const nota = Math.round(((valor + urgencia + risco) / tamanho) * 10) / 10
  const partes = [
    sugestao ? 'sugestão do agente' : item.origin === 'po' ? 'pedido seu' : 'etapa do plano',
    dias >= 2 ? `parado há ${dias} dias` : null,
    o.atrasado ? 'etapa atrasada' : null,
    espera ? 'espera você' : null,
    risco > 1 ? 'envolve segurança/produção' : null,
    tamanho > 1 ? `${tamanho - 1} etapa(s)` : null
  ].filter(Boolean)
  return { nota, valor, urgencia, risco, tamanho, porque: partes.join(' · ') }
}
