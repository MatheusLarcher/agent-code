/**
 * O último estado do git que o PC leu de cada projeto, só os números dos sinais
 * (●N ↑N ↓N). Alimentado pelas leituras que a tela do PC já faz (gitIpc) e pelos
 * resultados de buscar/baixar/enviar (gitNetworkIpc). A ponte do celular só LÊ
 * daqui: o celular nunca faz o git rodar nem dispara busca no GitHub.
 */
import type { GitState } from '../../shared/git'
import type { GitSignalCounts } from '../../shared/gitSignalTexts'

export interface GitCacheEntry extends GitSignalCounts {
  /** Quando o PC leu (ms). */
  at: number
}

/** Teto de projetos guardados; passou, sai o lido há mais tempo. */
const MAX_ENTRIES = 500
const entries = new Map<string, GitCacheEntry>()

/** Mesmo caminho com barra final, `\` ou outra caixa vira a mesma chave. */
export const gitCacheKey = (p: string): string => p.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()

/**
 * Guarda a leitura; qualquer estado que não seja repositório apaga a entrada (nada a
 * mostrar). Sem estado (ex.: busca que falhou sem reler) mantém o que já havia.
 */
export function rememberGitState(cwd: string, state: GitState | null | undefined, now = Date.now()): void {
  const k = gitCacheKey(cwd)
  if (!k || state === undefined) return
  entries.delete(k)
  if (state?.kind !== 'repo') return
  entries.set(k, { changed: state.changed, ahead: state.ahead, behind: state.behind, at: now })
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string)
}

export function readGitSignals(cwd: string): GitCacheEntry | null {
  return entries.get(gitCacheKey(cwd)) ?? null
}

/** Só para testes. */
export function clearGitStateCache(): void {
  entries.clear()
}
