import { useEffect, useRef, useState } from 'react'
import type { GitNetworkResult } from '@shared/gitNetwork'
import { openGitSave } from './gitDialogs'
import { IconGitSync } from './GitIcons'
import { networkFailureText } from './gitNetworkTexts'
import { refreshGitState } from './gitStatusStore'
import './git.css'

/**
 * Sincronizar TODOS os projetos com o GitHub (mockup docs/mockups/sincronizar-github.html):
 * um ícone discreto na barra de cima. Para cada projeto com GitHub: baixa (pull) e,
 * se houver salvamentos locais, envia (push). Projeto com agente trabalhando ou com
 * mudança não salva é pulado — nunca forçado — e ganha "Resolver".
 */

export type SyncOutcome =
  | { cwd: string; kind: 'ok'; pulled: number; pushed: number }
  | { cwd: string; kind: 'busy' | 'dirty' }
  | { cwd: string; kind: 'failed'; text: string }

interface Props {
  projects: string[]
  busyFor: (cwd: string) => boolean
}

const nameOf = (cwd: string): string => cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd
const failed = (): GitNetworkResult => ({ ok: false, code: 'operation-failed' })

/** Um projeto: lê o estado, decide se pula, baixa e envia. Exportado para teste. */
export async function syncOne(cwd: string, busy: boolean): Promise<SyncOutcome | null> {
  await window.api.gitFetch?.(cwd).catch(() => undefined)
  const state = await window.api.gitState(cwd).catch(() => null)
  if (!state || state.kind !== 'repo' || !state.hasOrigin) return null
  if (busy) return { cwd, kind: 'busy' }
  if (state.changed > 0) return { cwd, kind: 'dirty' }
  let pulled = 0
  let ahead = state.ahead
  if (state.behind > 0) {
    const r = await window.api.gitPull(cwd).catch(failed)
    if (!r.ok) return { cwd, kind: 'failed', text: networkFailureText(r) }
    pulled = state.behind
    ahead = r.ahead ?? ahead
  }
  if (ahead > 0) {
    const r = await window.api.gitPush(cwd).catch(failed)
    if (!r.ok) return { cwd, kind: 'failed', text: networkFailureText(r) }
  }
  return { cwd, kind: 'ok', pulled, pushed: ahead }
}

export function GitSyncAll({ projects, busyFor }: Props): JSX.Element {
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<SyncOutcome[] | null>(null)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!results) return
    const close = (e: MouseEvent): void => { if (!box.current?.contains(e.target as Node)) setResults(null) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [results])

  const run = async (): Promise<void> => {
    if (running) return
    setRunning(true)
    setResults(null)
    const out: SyncOutcome[] = []
    for (const cwd of projects) {
      const r = await syncOne(cwd, busyFor(cwd)).catch((): SyncOutcome => ({ cwd, kind: 'failed', text: 'Não deu para sincronizar.' }))
      if (r) out.push(r)
      refreshGitState(cwd)
    }
    setResults(out)
    setRunning(false)
  }

  const changed = results?.filter((r) => r.kind === 'ok' && (r.pulled || r.pushed)) ?? []
  const idle = results?.filter((r) => r.kind === 'ok' && !r.pulled && !r.pushed).length ?? 0
  const skipped = results?.filter((r) => r.kind !== 'ok') ?? []
  const what = (r: Extract<SyncOutcome, { kind: 'ok' }>): string =>
    [r.pulled && `${r.pulled} baixada${r.pulled > 1 ? 's' : ''}`, r.pushed && `${r.pushed} enviada${r.pushed > 1 ? 's' : ''}`].filter(Boolean).join(' · ')

  return (
    <span className="git-sync-all" ref={box}>
      <button
        type="button"
        className={`git-sync-btn${running ? ' spin' : ''}`}
        aria-label="Sincronizar todos os projetos com o GitHub"
        data-tip={running ? 'Sincronizando…' : 'Sincronizar todos os projetos com o GitHub'}
        aria-busy={running}
        onClick={() => void run()}
      >
        <IconGitSync size={16} />
      </button>
      {results && (
        <div className="git-sync-pop" role="status">
          <header>
            {results.length === 0 ? 'Nenhum projeto com GitHub' : skipped.length ? 'Sincronizado, com pendências' : 'Sincronizado com o GitHub'}
            <small>{results.length} {results.length === 1 ? 'projeto' : 'projetos'}</small>
          </header>
          {changed.map((r) => r.kind === 'ok' && (
            <div className="row" key={r.cwd}><span className="ic ok">✓</span>{nameOf(r.cwd)}<span className="st">{what(r)}</span></div>
          ))}
          {idle > 0 && <div className="row"><span className="ic ok">✓</span>{idle === 1 ? '1 projeto' : `${idle} projetos`}<span className="st">já estava{idle > 1 ? 'm' : ''} em dia</span></div>}
          {skipped.map((r) => (
            <div className="row" key={r.cwd}>
              <span className={`ic ${r.kind === 'busy' ? 'wa' : 'er'}`}>!</span>
              {nameOf(r.cwd)}
              <span className="st left" data-tip={r.kind === 'failed' ? r.text : undefined}>
                {r.kind === 'busy' ? 'agente trabalhando' : r.kind === 'dirty' ? 'mudanças não salvas' : 'não deu'}
              </span>
              {r.kind === 'dirty' && <button type="button" className="git-sync-fix" onClick={() => { setResults(null); openGitSave(r.cwd) }}>Resolver</button>}
            </div>
          ))}
        </div>
      )}
    </span>
  )
}
