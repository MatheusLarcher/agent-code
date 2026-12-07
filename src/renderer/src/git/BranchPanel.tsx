import { useState } from 'react'
import type { GitBringCode, GitBringResult, GitOtherBranch } from '@shared/gitBranches'
import { useUI } from '../ui/UiProvider'
import { isSeen, loadOtherBranches, markSeen, useOtherBranches } from './branchStore'
import { IconGitSpin, IconGitX } from './GitIcons'
import { refreshGitState } from './gitStatusStore'
import { useGitModalFocus } from './useGitModalFocus'
import './git.css'
import './branches.css'

const failures: Record<GitBringCode, string> = {
  'invalid-input': 'Não deu para identificar o projeto.',
  busy: 'O agente ainda está trabalhando neste projeto. Espere terminar.',
  gone: 'Essa branch não tem mais nada para trazer.',
  conflict: 'Há conflito. Peça ao agente para juntar.',
  'local-changes': 'Seus arquivos alterados seriam sobrescritos. Salve antes ou peça ao agente.',
  failed: 'Não deu para trazer. Nada mudou; peça ao agente para conferir.'
}
const when = (iso: string): string =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function Rail({ branch, current }: { branch: GitOtherBranch; current: string }): JSX.Element {
  const fresh = `${branch.count} ${branch.count === 1 ? 'novo' : 'novos'}`
  return (
    <svg className="gb-rail" viewBox="0 0 340 64" role="img" aria-label={`${branch.name}: ${fresh}; ${current} andou ${branch.behind}`}>
      <path className="main" d="M6 48H334" />
      <path className="side" d="M70 48C95 48 95 16 125 16H170" />
      <circle className="fork" cx="70" cy="48" r="4" />
      <circle className="new" cx="170" cy="16" r="6" />
      <circle className="here" cx="326" cy="48" r="5" />
      <text x="182" y="20">{fresh}</text>
      <text x="130" y="42">{current} andou {branch.behind}</text>
      <text x="292" y="63">você</text>
    </svg>
  )
}

interface Props { cwd: string; busy: boolean; onClose(): void; onAskAgent(cwd: string, text: string): void }

export function BranchPanel({ cwd, busy, onClose, onAskAgent }: Props): JSX.Element {
  const { notify } = useUI()
  const data = useOtherBranches(cwd, null)
  const [working, setWorking] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const card = useGitModalFocus(!!working, onClose)
  const current = data?.current ?? 'sua branch'

  const reload = async (): Promise<void> => {
    await loadOtherBranches(cwd)
    refreshGitState(cwd)
  }
  const check = async (): Promise<void> => {
    setChecking(true)
    const r = await window.api.gitFetch(cwd).catch(() => null)
    await reload()
    setChecking(false)
    if (r?.ok) notify('sucesso', 'Conferido agora.')
    else notify('erro', 'Não deu para conferir. Veja a conexão e tente de novo.')
  }
  const bring = async (name: string): Promise<void> => {
    setWorking(name)
    const r = await window.api.gitBringBranch(cwd, name).catch((): GitBringResult => ({ ok: false, code: 'failed' }))
    await reload()
    setWorking(null)
    if (r.ok) notify('sucesso', `${name} entrou na ${current}. Falta enviar ao GitHub.`)
    else notify('erro', failures[r.code ?? 'failed'])
  }
  const ask = (text: string): void => { onClose(); onAskAgent(cwd, text) }

  return (
    <div className="modal-overlay" onClick={() => !working && onClose()}>
      <div ref={card} tabIndex={-1} className="modal-card git-modal" role="dialog" aria-modal="true" aria-labelledby="gb-title" onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head">
          <h3 id="gb-title">Em outras branches</h3>
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={!!working} onClick={onClose}><IconGitX /></button>
        </div>
        <div className="git-modal-body gb-body">
          <p>Commits que ainda não estão na <b>{current}</b>.</p>
          {!data?.branches.length && (
            <div className="gb-empty"><b>Nada novo em outras branches</b>Quando alguém enviar um commit, ele aparece aqui.</div>
          )}
          {data?.branches.map((branch) => {
            const conflicts = branch.conflicts ?? []
            const seen = isSeen(cwd, branch)
            const list = branch.commits.map((c) => `${c.hash} ${c.subject}`).join('\n')
            return (
              <article className="gb-branch" key={branch.name}>
                <h4>{branch.name}<span>{seen ? 'visto' : 'novo'}</span></h4>
                <Rail branch={branch} current={current} />
                {branch.commits.map((c) => (
                  <div className="gb-commit" key={c.hash}><p>{c.subject}</p><small>{c.author} · {when(c.when)} · {c.hash}</small></div>
                ))}
                {branch.count > branch.commits.length && <small className="gb-more">e mais {branch.count - branch.commits.length}</small>}
                <p className={`gb-check${branch.conflicts && !conflicts.length ? '' : ' bad'}`}>
                  {!branch.conflicts
                    ? 'Não deu para testar a junção neste PC.'
                    : conflicts.length ? `Conflita com a ${current}: ${conflicts.join(', ')}` : `✓ Junta na ${current} sem conflito`}
                </p>
                <details>
                  <summary>{branch.files.length} {branch.files.length === 1 ? 'arquivo alterado' : 'arquivos alterados'} (+{branch.added} −{branch.removed})</summary>
                  <ul>{branch.files.map((f) => <li key={f}>{f}</li>)}</ul>
                </details>
                <div className="gb-acts">
                  {conflicts.length ? (
                    <button type="button" className="git-btn primary" onClick={() => ask(`Junte a branch origin/${branch.name} na ${current}. Há conflito em: ${conflicts.join(', ')}. Mostre o conflito antes de mudar qualquer arquivo e não envie ao GitHub.`)}>
                      Pedir ao agente para juntar
                    </button>
                  ) : (
                    <button type="button" className="git-btn primary" disabled={busy || !!working || !data.current} data-tip={busy ? 'Espere o agente terminar.' : undefined} onClick={() => void bring(branch.name)}>
                      {working === branch.name ? <><IconGitSpin size={15} />Trazendo…</> : `Trazer para ${current}`}
                    </button>
                  )}
                  <button type="button" className="git-btn" onClick={() => ask(`Revise os commits da branch origin/${branch.name} que ainda não estão na ${current} e explique o que mudam e os riscos, sem alterar nada:\n${list}`)}>
                    Pedir revisão
                  </button>
                  {!seen && <button type="button" className="git-btn ghost" onClick={() => markSeen(cwd, branch)}>Já vi</button>}
                </div>
                <p className="gb-note">{conflicts.length ? 'O agente mostra o conflito antes de mudar qualquer arquivo.' : 'Só neste PC. Você escolhe depois se envia ao GitHub.'}</p>
              </article>
            )
          })}
          {!!data?.quiet.length && (
            <details>
              <summary>{data.quiet.length} {data.quiet.length === 1 ? 'branch sem nada novo' : 'branches sem nada novo'}</summary>
              <ul>{data.quiet.map((n) => <li key={n}>{n}</li>)}</ul>
            </details>
          )}
        </div>
        <div className="git-modal-foot">
          <button type="button" className="git-btn left" disabled={checking} onClick={() => void check()}>{checking ? 'Conferindo…' : 'Conferir agora'}</button>
          <button type="button" className="git-btn ghost" disabled={!!working} onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  )
}
