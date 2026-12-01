import type { FundoStore } from './fundoStore'

/**
 * Handle único do registro de trabalhos em segundo plano no processo (molde do
 * runtime das tarefas): o index.ts publica o store no boot e a sessão registra o
 * MCP `fundo` com ele.
 */
let store: FundoStore | null = null

export function configureFundoRuntime(s: FundoStore | null): void {
  store = s
}

export function fundoStore(): FundoStore | null {
  return store
}
