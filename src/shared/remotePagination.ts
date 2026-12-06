/** Contrato HTTP da lista do celular; o catálogo desktop → main continua completo. */
export const CONVERSATION_PAGE = 10
export const CONVERSATION_PAGE_MAX = 50
export const CONVERSATION_IDS_MAX = 100
export interface ConversationPageInfo {
  nextCursor: string | null
  removed?: string[]
}

export function pageLimit(raw: string | null, fallback = CONVERSATION_PAGE, max = CONVERSATION_PAGE_MAX): number {
  if (raw === null) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error('limite inválido')
  return n
}
