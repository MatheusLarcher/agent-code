import { useEffect, useRef, useState } from 'react'
import type { GithubCloneResult, GithubRepoView } from '@shared/githubRepos'

export type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; reason: 'disconnected' | 'network' }
  | { kind: 'ready'; repos: GithubRepoView[]; hasMore: boolean; page: number; more: 'idle' | 'loading' | 'error' }

export interface Cloning { fullName: string; percent: number }

const cloneError: Partial<Record<Extract<GithubCloneResult, { ok: false }>['reason'], string>> = {
  'invalid-name': 'O nome deste projeto não pode virar uma pasta nesta máquina.',
  'no-room': 'Já existem muitas pastas com esse nome. Troque a pasta dos projetos e tente de novo.',
  disconnected: 'Sua conta do GitHub foi desconectada. Conecte de novo para copiar.',
  busy: 'Espere terminar a cópia em andamento.',
  'unknown-repo': 'A lista mudou. Atualize e tente de novo.'
}
export const cloneErrorText = (r: GithubCloneResult): string =>
  (!r.ok && cloneError[r.reason]) || 'Não deu para copiar o projeto. Confira sua conexão e tente de novo.'

/** Lista paginada, pasta padrão e uma cópia (clone) por vez. O token nunca chega aqui. */
export function useGithubRepos(enabled: boolean) {
  const [list, setList] = useState<ListState>({ kind: 'loading' })
  const [root, setRoot] = useState('')
  const [clientId, setClientId] = useState('')
  const [cloning, setCloning] = useState<Cloning | null>(null)
  const generation = useRef(0)

  const load = async (page: number): Promise<void> => {
    const gen = page === 1 ? ++generation.current : generation.current
    if (page === 1) setList({ kind: 'loading' })
    else setList((l) => (l.kind === 'ready' ? { ...l, more: 'loading' } : l))
    const r = await window.api.githubRepos(page).catch(() => ({ ok: false as const, reason: 'network' as const }))
    if (gen !== generation.current) return
    if (!r.ok) {
      const reason = r.reason === 'disconnected' ? 'disconnected' : 'network'
      if (page === 1) setList({ kind: 'error', reason })
      else setList((l) => (l.kind === 'ready' ? { ...l, more: 'error' } : l))
      return
    }
    setRoot(r.root)
    setClientId(r.clientId)
    setList((l) => ({
      kind: 'ready', page, hasMore: r.hasMore, more: 'idle',
      repos: page === 1 || l.kind !== 'ready' ? r.repos : [...l.repos, ...r.repos.filter((x) => !l.repos.some((y) => y.fullName === x.fullName))]
    }))
  }

  useEffect(() => {
    if (!enabled) return undefined
    void load(1)
    void window.api.githubCloneRoot?.().then(setRoot, () => undefined)
    return window.api.onGithubCloneProgress?.((p) => setCloning((c) => (c && c.fullName === p.fullName ? { ...c, percent: p.percent } : c)))
  }, [enabled])

  const clone = async (repo: GithubRepoView): Promise<GithubCloneResult> => {
    setCloning({ fullName: repo.fullName, percent: 0 })
    try {
      return await window.api.githubClone(repo.fullName).catch((): GithubCloneResult => ({ ok: false, reason: 'failed' }))
    } finally {
      setCloning(null)
    }
  }

  const pickRoot = async (): Promise<void> => {
    const next = await window.api.githubPickCloneRoot().catch(() => null)
    if (next) { setRoot(next); void load(1) }
  }

  return { list, root, clientId, cloning, reload: () => void load(1), loadMore: () => { if (list.kind === 'ready') void load(list.page + 1) }, clone, pickRoot }
}
