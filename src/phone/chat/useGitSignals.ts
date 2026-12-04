/**
 * Os números ●N ↑N ↓N do projeto da conversa, lidos do PC por `/api/git-signals`.
 * Só leitura: a ponte devolve o que o PC já sabe (o celular nunca faz o git rodar).
 * Relê ao abrir a conversa, ao reconectar, no começo/fim de cada turno e a cada 30 s
 * com a conversa aberta. Sem conexão devolve null na hora: número velho nunca aparece.
 */
import { useEffect, useState } from 'react'
import type { GitSignalCounts, GitSignalsResponse } from '@shared/gitSignalTexts'
import { isSandboxProjectPath } from '@shared/projectColor'
import { client } from '../app/runtime'
import { useStore } from '../core/store'

export const GIT_SIGNALS_REFRESH_MS = 30_000

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, 999_999) : 0)

/** Valida a resposta da ponte (PC antigo ou resposta estranha: nada a mostrar). */
export function parseGitSignals(body: unknown): GitSignalCounts | null {
  const s = (body as Partial<GitSignalsResponse> | null)?.signals
  if (!s || typeof s !== 'object') return null
  return { changed: count(s.changed), ahead: count(s.ahead), behind: count(s.behind) }
}

/** Texto curto do botão para leitor de tela, como no mockup: "3 alterados, 1 para enviar, 2 para baixar". */
export function gitSignalsSummary(s: GitSignalCounts): string {
  const parts: string[] = []
  if (s.changed > 0) parts.push(`${s.changed} ${s.changed === 1 ? 'alterado' : 'alterados'}`)
  if (s.ahead > 0) parts.push(`${s.ahead} para enviar`)
  if (s.behind > 0) parts.push(`${s.behind} para baixar`)
  return parts.join(', ')
}

export const hasGitSignals = (s: GitSignalCounts | null): s is GitSignalCounts =>
  !!s && (s.changed > 0 || s.ahead > 0 || s.behind > 0)

export function useGitSignals(cwd: string, busy: boolean): GitSignalCounts | null {
  const online = useStore(client.store, (s) => s.online)
  const base = useStore(client.store, (s) => s.base)
  const enabled = online && !!cwd && !isSandboxProjectPath(cwd)
  const key = `${base}|${cwd}`
  const [data, setData] = useState<{ key: string; signals: GitSignalCounts | null } | null>(null)

  useEffect(() => {
    if (!enabled) {
      setData(null)
      return
    }
    let alive = true
    const load = (): void => {
      client
        .request<GitSignalsResponse>(`/api/git-signals?cwd=${encodeURIComponent(cwd)}`)
        .then((r) => alive && setData({ key, signals: parseGitSignals(r) }))
        // 403 (projeto do outro PC), 404 (PC sem a rota) ou rede: some, nunca fica o número velho.
        .catch(() => alive && setData({ key, signals: null }))
    }
    load()
    const timer = setInterval(load, GIT_SIGNALS_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [enabled, key, cwd, busy])

  return enabled && data?.key === key ? data.signals : null
}
