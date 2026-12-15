import { useState } from 'react'
import type { GitBringCode, GitBringResult, GitOtherBranch } from '@shared/gitBranches'
import { useUI } from '../ui/UiProvider'
import { BranchDiff, BranchFileList } from './BranchFiles'
import { resizerProps, useBranchView } from './branchLayout'
import { isSeen, loadOtherBranches, markSeen, useOtherBranches } from './branchStore'
import { gitWork, useGitWorking } from './gitDialogs'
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
  const working = useGitWorking(cwd)
  const [checking, setChecking] = useState(false)
  // Fechar durante o "Trazendo…" só esconde a janela: a operação continua e avisa no fim.
  const card = useGitModalFocus(false, onClose)
  const view = useBranchView()
  const [tab, setTab] = useState<string | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const current = data?.current ?? 'sua branch'
  const branch = data?.branches.find((b) => b.name === tab) ?? data?.branches[0]
  const file = branch?.files.find((f) => f.path === path) ?? branch?.files[0]
  const open = view.open && !!branch
  const conflicts = branch?.conflicts ?? []
  /** Todas as que entram sem conflito: é o que "Trazer tudo" leva. */
  const clean = data?.branches.filter((b) => !b.conflicts?.length).map((b) => b.name) ?? []
  const bringOff = busy || !!working || !data?.current
  const bringTip = busy ? 'Espere o agente terminar.' : undefined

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
  /** Traz as branches em ordem e para na primeira que falhar; segue com a janela fechada. */
  const bring = async (names: string[]): Promise<void> => {
    let done = 0
    let fail: string | null = null
    await gitWork(cwd, names.length > 1 ? `Trazendo ${names.length} branches…` : `Trazendo ${names[0]}…`, async () => {
      for (const name of names) {
        const r = await window.api.gitBringBranch(cwd, name).catch((): GitBringResult => ({ ok: false, code: 'failed' }))
        if (!r.ok) { fail = `${names.length > 1 ? `${name}: ` : ''}${failures[r.code ?? 'failed']}`; break }
        done++
      }
      await reload()
    }).catch(() => { fail = failures.failed })
    if (done) notify('sucesso', `${done > 1 ? `${done} branches entraram` : `${names[0]} entrou`} na ${current}. Falta enviar ao GitHub.`)
    if (fail) notify('erro', fail)
  }
  const ask = (text: string): void => { onClose(); onAskAgent(cwd, text) }

  const askReview = (b: GitOtherBranch): void =>
    ask(`Revise os commits da branch origin/${b.name} que ainda não estão na ${current} e explique o que mudam e os riscos, sem alterar nada:\n${b.commits.map((c) => `${c.hash} ${c.subject}`).join('\n')}`)
  const edge = (side: 1 | -1) => resizerProps({
    className: `gb-edge ${side < 0 ? 'l' : 'r'}`,
    label: 'Largura da janela',
    start: (el) => el.parentElement?.offsetWidth || view.width,
    // A janela é centralizada: cresce dos dois lados.
    move: (from, dx) => view.setWidth(from + 2 * dx * side),
    reset: view.resetWidth
  })

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div ref={card} tabIndex={-1} className={`modal-card git-modal gb-modal${open ? ' open' : ''}`} style={{ width: view.width }} role="dialog" aria-modal="true" aria-labelledby="gb-title" onClick={(e) => e.stopPropagation()}>
        <div className="gb-head">
          <h3 id="gb-title">Em outras branches</h3>
          <div className="gb-tabs">
            {data?.branches.map((b) => (
              <button type="button" key={b.name} className={isSeen(cwd, b) ? 'seen' : undefined} aria-pressed={b.name === branch?.name} onClick={() => { setTab(b.name); setPath(null) }}>
                {b.name}<i>{b.count} {b.count === 1 ? 'novo' : 'novos'}</i>
              </button>
            ))}
          </div>
          {branch && (
            <button type="button" className="gb-toggle" aria-expanded={open} onClick={() => view.setOpen(!open)}>
              {open ? 'Esconder código' : 'Mostrar código'}
            </button>
          )}
          <button type="button" className="git-x" aria-label="Fechar" data-tip={working ? 'Fechar e continuar em segundo plano' : 'Fechar'} onClick={onClose}><IconGitX /></button>
        </div>

        {!branch ? (
          <div className="gb-empty"><b>Nada novo em outras branches</b>Quando alguém enviar um commit, ele aparece aqui.</div>
        ) : (
          <>
            <div className="gb-sum">
              <div className="gb-about">
                <div className="gb-commits">
                  {branch.commits.map((c) => (
                    <div className="gb-commit" key={c.hash}><p>{c.subject}</p><small>{c.author} · {when(c.when)} · {c.hash}</small></div>
                  ))}
                  {branch.count > branch.commits.length && <small className="gb-more">e mais {branch.count - branch.commits.length}</small>}
                </div>
                <p className={`gb-check${branch.conflicts && !conflicts.length ? '' : ' bad'}`}>
                  {!branch.conflicts
                    ? 'Não deu para testar a junção neste PC.'
                    : conflicts.length
                      ? `Conflita com a ${current} em ${conflicts.length} ${conflicts.length === 1 ? 'arquivo' : 'arquivos'}`
                      : `✓ Junta na ${current} sem conflito`}
                  <span> · {conflicts.length ? 'o agente mostra o conflito antes de mudar algo' : 'trazer muda só este PC'}</span>
                </p>
              </div>
              <Rail branch={branch} current={current} />
            </div>
            <div className="gb-split" style={open ? { gridTemplateColumns: `${view.listW}px 7px minmax(0, 1fr)` } : undefined}>
              <BranchFileList branch={branch} selected={file?.path} onSelect={(next) => { setPath(next); if (!open) view.setOpen(true) }} />
              {open && (
                <>
                  <div {...resizerProps({
                    className: 'gb-bar',
                    label: 'Largura da lista de arquivos',
                    start: (el) => (el.previousElementSibling as HTMLElement | null)?.offsetWidth || view.listW,
                    move: (from, dx) => view.setListW(from + dx),
                    reset: view.resetListW
                  })} />
                  {file ? <BranchDiff cwd={cwd} branch={branch.name} tip={branch.tip} file={file} /> : <div className="gb-empty">Nenhum arquivo mudou.</div>}
                </>
              )}
            </div>
          </>
        )}

        <div className="git-modal-foot gb-foot">
          <button type="button" className="git-btn" disabled={checking} onClick={() => void check()}>{checking ? 'Conferindo…' : 'Conferir agora'}</button>
          <span className="gb-quiet">
            {!!data?.quiet.length && (
              <span data-tip={data.quiet.join(', ')}>{data.quiet.length} {data.quiet.length === 1 ? 'branch sem nada novo' : 'branches sem nada novo'}</span>
            )}
          </span>
          {branch && (
            <>
              {!isSeen(cwd, branch) && <button type="button" className="git-btn ghost" onClick={() => markSeen(cwd, branch)}>Já vi</button>}
              <button type="button" className="git-btn" onClick={() => askReview(branch)}>Pedir revisão</button>
              {conflicts.length ? (
                <button type="button" className={`git-btn${clean.length > 1 ? '' : ' primary'}`} onClick={() => ask(`Junte a branch origin/${branch.name} na ${current}. Há conflito em: ${conflicts.join(', ')}. Mostre o conflito antes de mudar qualquer arquivo, mantenha as mudanças dos dois lados (se não der, me pergunte) e não envie ao GitHub.`)}>
                  Pedir ao agente para juntar
                </button>
              ) : (
                <button type="button" className={`git-btn${clean.length > 1 ? '' : ' primary'}`} disabled={bringOff} data-tip={bringTip} onClick={() => void bring([branch.name])}>
                  {working && clean.length < 2 ? <><IconGitSpin size={15} />Trazendo…</> : clean.length > 1 ? 'Trazer só esta' : `Trazer para ${current}`}
                </button>
              )}
              {clean.length > 1 && (
                <button type="button" className="git-btn primary" disabled={bringOff} data-tip={bringTip} onClick={() => void bring(clean)}>
                  {working ? <><IconGitSpin size={15} />Trazendo…</> : `Trazer tudo para ${current}`}
                </button>
              )}
            </>
          )}
        </div>
        <div {...edge(-1)} />
        <div {...edge(1)} />
      </div>
    </div>
  )
}
