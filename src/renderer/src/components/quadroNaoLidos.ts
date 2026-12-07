/**
 * "Não lido" no quadro (modelo do Orca): o pedido que mudou de um jeito que importa e que você
 * ainda não abriu fica em negrito, e o sino lista essas mudanças. Guardado só neste PC
 * (localStorage), por cartão: o último status e a última ação do usuário que você viu.
 */
import { boardItemStatus, boardItemTitle, type BoardItem, type BoardItemStatus } from '../../../shared/ipc'

export interface Visto {
  status: BoardItemStatus
  acao: string | null
}
export type Vistos = Record<string, Visto>
export type TipoMudanca = 'voce' | 'concluido' | 'reaberto' | 'novo'
export interface Mudanca {
  id: string
  tipo: TipoMudanca
  titulo: string
  texto: string
}

const CHAVE = 'agentcode.quadro.vistos'
const ORDEM: TipoMudanca[] = ['voce', 'concluido', 'reaberto', 'novo']

export function instantaneo(item: BoardItem): Visto {
  return { status: boardItemStatus(item), acao: item.poUserAction?.trim() || null }
}

export function mudancaDoCartao(item: BoardItem, visto: Visto | undefined): Mudanca | null {
  const titulo = boardItemTitle(item)
  const agora = instantaneo(item)
  const m = (tipo: TipoMudanca, texto: string): Mudanca => ({ id: item.id, tipo, titulo, texto })
  if (!visto) return m('novo', `Novo: ${titulo}`)
  if (agora.acao && agora.acao !== visto.acao) return m('voce', `⚠ Você precisa: ${agora.acao}`)
  if (agora.status === 'completed' && visto.status !== 'completed') return m('concluido', `✓ Concluído: ${titulo}`)
  if (visto.status === 'completed' && agora.status !== 'completed') return m('reaberto', `Reaberto: ${titulo}`)
  return null
}

/** As mudanças não vistas, "você precisa" primeiro. `null` (nada guardado ainda): nenhuma. */
export function mudancasDoQuadro(items: readonly BoardItem[], vistos: Vistos | null): Mudanca[] {
  if (!vistos) return []
  return items
    .filter((i) => !i.dismissedAt)
    .map((i) => mudancaDoCartao(i, vistos[i.id]))
    .filter((m): m is Mudanca => m !== null)
    .sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo))
}

export function lerVistos(): Vistos | null {
  try {
    const raw = localStorage.getItem(CHAVE)
    return raw ? (JSON.parse(raw) as Vistos) : null
  } catch {
    return null
  }
}

export function gravarVistos(vistos: Vistos): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(vistos))
  } catch {
    // sem armazenamento, o negrito só dura até fechar o app
  }
}
