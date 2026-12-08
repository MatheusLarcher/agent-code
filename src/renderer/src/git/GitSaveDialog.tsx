import { useEffect, useMemo, useRef, useState } from 'react'
import { deterministicCommitMessage, type GitPrepareSaveResult, type GitSaveFile } from '@shared/git'
import type { GitNetworkInfo, GitNetworkResult } from '@shared/gitNetwork'
import type { GitOtherFile } from '@shared/gitBranches'
import { BranchDiff } from './BranchFiles'
import './branches.css'
import { resizerProps, SAVE_VIEW_DEFAULT, SAVE_VIEW_KEY, useBranchView } from './branchLayout'
import { useUI } from '../ui/UiProvider'
import { IconGitAlert, IconGitLock, IconGitSpin, IconGitX } from './GitIcons'
import { openGitNetwork } from './gitDialogs'
import { GitNetworkFailure } from './GitNetworkDialog'
import { askAgentNetwork } from './gitNetworkTexts'
import { refreshGitState } from './gitStatusStore'
import {
  ASK_AGENT, askAgentMessage, BUSY_TEXT, BUSY_TITLE, KIND_LABEL, NOTE_LARGE, savedToast, sentToast, whyBlocked
} from './gitSaveTexts'
import { openGithubDialog, useGithub } from '../github/githubStore'
import { GithubIcon } from '../github/GithubIcon'
import '../github/github.css'
import './git.css'

/**
 * A janela de salvar (tela B): sempre abre com os arquivos alterados todos
 * marcados e a mensagem já escrita (a determinística na hora; a do modelo
 * troca quando chegar, se o usuário ainda não digitou). Um clique salva: a
 * janela já é a confirmação. Arquivo barrado fica travado, sem "incluir mesmo
 * assim" — só "Pedir para o agente conferir".
 */

export interface GitSaveDialogProps {
  cwd: string
  /** Alguma conversa do projeto trabalhando (turno ou subagente em segundo plano). */
  busy: boolean
  /** Pode pedir a mensagem ao modelo (conta com folga). */
  allowLlm: boolean
  convId?: string
  onClose: () => void
  /** Fecha a janela e leva o pedido pronto à conversa do projeto. */
  onAskAgent: (cwd: string, text: string) => void
}

const folderName = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

const DIFF_STATUS: Record<GitSaveFile['kind'], GitOtherFile['status']> = {
  modified: 'changed', added: 'new', untracked: 'new', deleted: 'removed', renamed: 'renamed', conflict: 'changed'
}

/** O arquivo da janela de salvar no formato do visualizador de código das branches. */
const toDiffFile = (f: GitSaveFile): GitOtherFile => ({
  path: f.path,
  status: DIFF_STATUS[f.kind],
  added: f.added ?? 0,
  removed: f.removed ?? 0,
  binary: !!f.binary
})

/** Ícone do status, no estilo do GitHub: quadrado com +, •, −, → ou !. O nome vai na dica. */
function KindIcon({ kind }: { kind: GitSaveFile['kind'] }): JSX.Element {
  const mark =
    kind === 'added' || kind === 'untracked' ? <path d="M8 5v6M5 8h6" />
      : kind === 'deleted' ? <path d="M5 8h6" />
      : kind === 'renamed' ? <path d="M5 8h5.5M8.5 5.5 11 8l-2.5 2.5" />
      : kind === 'conflict' ? <path d="M8 4.8v3.8M8 11.1v.1" />
      : <circle cx="8" cy="8" r="1.8" fill="currentColor" stroke="none" />
  return (
    <span className={`kind kind-${kind}`} data-tip={KIND_LABEL[kind]} aria-label={KIND_LABEL[kind]} role="img">
      <svg width={16} height={16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="1.8" y="1.8" width="12.4" height="12.4" rx="3" />
        {mark}
      </svg>
    </span>
  )
}

/** As edições do arquivo, como no GitHub: +N em verde e −N em vermelho. */
function LineCounts({ file }: { file: GitSaveFile }): JSX.Element | null {
  if (file.binary) return <span className="lines bin" data-tip="Arquivo que não é texto">bin</span>
  if (file.added === undefined && file.removed === undefined) return null
  return (
    <span className="lines" data-tip={`${file.added ?? 0} linhas a mais, ${file.removed ?? 0} a menos`}>
      {!!file.added && <span className="add">+{file.added}</span>}
      {!!file.removed && <span className="del">−{file.removed}</span>}
      {!file.added && !file.removed && <span className="zero">0</span>}
    </span>
  )
}

/** Pasta apagada e nome em destaque; o que não cabe corta com "…" (a pasta primeiro), nunca por cima do status. */
function FilePath({ path }: { path: string }): JSX.Element {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return (
    <span className="path" data-tip={path}>
      {i >= 0 && <span className="dir">{path.slice(0, i + 1)}</span>}
      <span className="name">{path.slice(i + 1)}</span>
    </span>
  )
}

export function GitSaveDialog({ cwd, busy, allowLlm, convId, onClose, onAskAgent }: GitSaveDialogProps): JSX.Element {
  const { notify } = useUI()
  const github = useGithub()
  const [prep, setPrep] = useState<GitPrepareSaveResult | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState('')
  const [edited, setEdited] = useState(false)
  const editedRef = useRef(false)
  editedRef.current = edited
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const [net, setNet] = useState<GitNetworkInfo | null>(null)
  /** Falha de "Salvar e enviar". Com `committed`, o salvamento já existe: nunca salvar de novo. */
  const [sendFail, setSendFail] = useState<GitNetworkResult | null>(null)
  const alive = useRef(true)
  useEffect(() => () => void (alive.current = false), [])

  const files: GitSaveFile[] = prep?.ok ? prep.files : []
  const selectable = useMemo(() => files.filter((f) => !f.blocked), [files])
  /** "Ver edições" abre a metade da direita com as edições do arquivo escolhido (como no GitHub Desktop). */
  const view = useBranchView(SAVE_VIEW_KEY, SAVE_VIEW_DEFAULT)
  const [viewing, setViewing] = useState<string | null>(null)
  const viewingFile = selectable.find((f) => f.path === viewing) ?? selectable[0] ?? null
  const open = view.open && !!viewingFile && !sendFail?.committed
  const pick = (path: string): void => { setViewing(path); if (!view.open) view.setOpen(true) }
  const selected = selectable.filter((f) => checked.has(f.path)).map((f) => f.path)

  const suggest = (paths: string[]): void => {
    if (!allowLlm || !paths.length || !window.api?.gitSuggestMessage) return
    setSuggesting(true)
    void window.api
      .gitSuggestMessage(cwd, paths, convId)
      .catch(() => null)
      .then((text) => {
        if (!alive.current) return
        setSuggesting(false)
        if (text && !editedRef.current) setMessage(text)
      })
  }

  useEffect(() => {
    let off = false
    void window.api.gitNetworkInfo?.(cwd).then((info) => { if (!off) setNet(info) }, () => undefined)
    void window.api.gitPrepareSave(cwd).then((r) => {
      if (off) return
      setPrep(r)
      if (!r.ok) return
      const ok = r.files.filter((f) => !f.blocked).map((f) => f.path)
      setChecked(new Set(ok))
      setMessage(r.message)
      suggest(ok)
    })
    return () => void (off = true)
  }, [cwd])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [saving, onClose])

  const toggle = (path: string): void => {
    const next = new Set(checked)
    next.has(path) ? next.delete(path) : next.add(path)
    setChecked(next)
    if (!edited) setMessage(deterministicCommitMessage(selectable.filter((f) => next.has(f.path)).map((f) => f.path)))
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    const r = await window.api.gitCommit({ cwd, files: selected, message }).catch(() => ({ ok: false, error: 'Não deu para salvar.' }))
    if (!alive.current) return
    setSaving(false)
    refreshGitState(cwd)
    if (!r.ok) {
      setError(r.error ?? 'Não deu para salvar.')
      return
    }
    notify('sucesso', savedToast(selected.length))
    onClose()
  }

  const saveAndSend = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    setSendFail(null)
    const r = await window.api.gitSaveAndPush({ cwd, files: selected, message }).catch((): GitNetworkResult => ({ ok: false, code: 'operation-failed' }))
    if (!alive.current) return
    setSaving(false)
    refreshGitState(cwd)
    if (r.ok) {
      notify('sucesso', sentToast(selected.length))
      onClose()
      return
    }
    setSendFail(r)
  }

  const ask = (file: GitSaveFile): void => {
    onClose()
    onAskAgent(cwd, askAgentMessage(file))
  }

  const canSave = !!prep?.ok && selected.length > 0 && message.trim().length > 0 && !saving
  const canSend = !!net?.github && net.connected && net.hasOrigin && !!prep?.ok && !prep.state.detached
  const committed = !!sendFail?.committed
  const edge = (side: 1 | -1) => resizerProps({
    className: `gb-edge ${side < 0 ? 'l' : 'r'}`,
    label: 'Largura da janela',
    start: (el) => el.parentElement?.offsetWidth || view.width,
    // A janela é centralizada: cresce dos dois lados.
    move: (from, dx) => view.setWidth(from + 2 * dx * side),
    reset: view.resetWidth
  })
  const askSend = (): void => { if (!sendFail) return; onClose(); onAskAgent(cwd, askAgentNetwork(sendFail, 'save')) }
  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div
        className={`modal-card git-modal gs-modal${open ? ' open' : ''}`}
        style={open ? { width: view.width } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="git-save-title"
        onClick={(e) => e.stopPropagation()}
      >
        {open && <><div {...edge(-1)} /><div {...edge(1)} /></>}
        <div className="git-modal-head">
          <h3 id="git-save-title">Salvar mudanças de {folderName(cwd)}</h3>
          {!!viewingFile && !sendFail?.committed && (
            <button type="button" className="gb-toggle" aria-expanded={open} disabled={saving} onClick={() => view.setOpen(!open)}>
              {open ? 'Esconder edições' : 'Ver edições'}
            </button>
          )}
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={saving} onClick={onClose}>
            <IconGitX />
          </button>
        </div>
        <div className="gs-split" style={open ? { gridTemplateColumns: `${view.listW}px 7px minmax(0, 1fr)` } : undefined}>
        <div className="git-modal-body">
          {busy && (
            <div className="git-banner" role="status">
              <IconGitAlert />
              <div><b>{BUSY_TITLE}</b><br />{BUSY_TEXT}</div>
            </div>
          )}
          {error && (
            <div className="git-banner err" role="alert">
              <IconGitAlert />
              <div>{error}</div>
            </div>
          )}
          {sendFail && <GitNetworkFailure result={sendFail} />}
          {committed && <p className="strong">As mudanças já ficaram salvas neste computador (commit). Falta só enviar para o GitHub (push).</p>}
          {!prep && <div className="git-waiting"><IconGitSpin />Vendo o que mudou…</div>}
          {prep && !prep.ok && (
            <div className="git-banner err" role="alert"><IconGitAlert /><div>{prep.error}</div></div>
          )}
          {!committed && prep?.ok && files.length === 0 && <p className="strong">Nada para salvar: nenhum arquivo alterado.</p>}
          {!committed && prep?.ok && files.length > 0 && (
            <>
              <div className="git-label">O que mudou <span>· {selected.length} de {files.length} marcados</span></div>
              <div className="git-files">
                {files.map((f) =>
                  f.blocked ? (
                    <div className="git-file blocked" key={f.path}>
                      <span className="lock"><IconGitLock /></span>
                      <div className="col">
                        <div className="path" data-tip={f.path}>{f.path}</div>
                        <div className="why">{whyBlocked(f)}</div>
                        <button type="button" className="git-btn ask" onClick={() => ask(f)}>{ASK_AGENT}</button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`git-file pick${open && viewingFile?.path === f.path ? ' on' : ''}`}
                      key={f.path}
                      onClick={(e) => { if (!(e.target instanceof HTMLInputElement)) pick(f.path) }}
                    >
                      <input type="checkbox" aria-label={`Incluir ${f.path}`} checked={checked.has(f.path)} disabled={saving} onChange={() => toggle(f.path)} />
                      <button type="button" className="col" aria-current={open && viewingFile?.path === f.path ? 'true' : undefined} aria-label={`Ver as edições de ${f.path}`}>
                        <FilePath path={f.path} />
                        {f.large && <span className="note">{NOTE_LARGE}</span>}
                      </button>
                      <LineCounts file={f} />
                      <KindIcon kind={f.kind} />
                    </div>
                  )
                )}
              </div>
              {prep.truncated && <p className="git-waiting">Mostrando os primeiros {files.length} arquivos.</p>}
              <div className="git-label">
                <label htmlFor="git-save-message">Descrição do que foi feito</label>
                {suggesting && <span className="git-waiting" style={{ margin: 0 }}><IconGitSpin size={13} />escrevendo…</span>}
              </div>
              <textarea
                id="git-save-message"
                value={message}
                disabled={saving}
                onChange={(e) => {
                  setMessage(e.target.value)
                  setEdited(true)
                }}
              />
            </>
          )}
          {!committed && !!net?.github && !net.connected && (
            <div className="github-invite">
              <GithubIcon size={16} />
              <span>Suas mudanças ficam salvas neste computador.</span>
              <button type="button" className="git-btn" disabled={saving || github.pending} onClick={() => { onClose(); openGithubDialog() }}>Conectar GitHub</button>
            </div>
          )}
        </div>
        {open && viewingFile && (
          <>
            <div {...resizerProps({
              className: 'gb-bar',
              label: 'Largura da lista de arquivos',
              start: (el) => (el.previousElementSibling as HTMLElement | null)?.offsetWidth || view.listW,
              move: (from, dx) => view.setListW(from + dx),
              reset: view.resetListW
            })} />
            <BranchDiff cwd={cwd} branch="" tip="" working file={toDiffFile(viewingFile)} />
          </>
        )}
        </div>
        <div className="git-modal-foot">
          {committed && sendFail ? (
            <>
              <button type="button" className="git-btn ghost" onClick={onClose}>Fechar</button>
              {sendFail.code === 'connect-github' ? (
                <button type="button" className="git-btn" onClick={() => { onClose(); openGithubDialog() }}>Conectar GitHub</button>
              ) : sendFail.code === 'push-rejected' ? (
                <button type="button" className="git-btn" disabled={busy} data-tip={busy ? 'Espere o agente terminar para baixar.' : 'Baixar atualizações (pull)'} onClick={() => openGitNetwork(cwd, 'pull')}>Baixar atualizações (pull)</button>
              ) : (
                <button type="button" className="git-btn" onClick={() => openGitNetwork(cwd, 'push')}>Tentar enviar de novo (push)</button>
              )}
              <button type="button" className="git-btn primary" onClick={askSend}>Pedir para o agente resolver</button>
            </>
          ) : busy && prep?.ok && files.length > 0 ? (
            <>
              <button type="button" className="git-btn" disabled={saving} onClick={onClose}>Esperar terminar</button>
              <button type="button" className="git-btn primary" disabled={!canSave} onClick={() => void save()}>
                {saving ? <><IconGitSpin size={15} />Salvando…</> : 'Salvar mesmo assim'}
              </button>
            </>
          ) : prep?.ok && files.length > 0 && canSend ? (
            <>
              {sendFail && <button type="button" className="git-btn ghost left" disabled={saving} onClick={askSend}>Pedir para o agente resolver</button>}
              <button type="button" className="git-btn" disabled={!canSave} onClick={() => void save()}>Só salvar <span className="git-term">(commit)</span></button>
              <button type="button" className="git-btn primary" disabled={!canSave} onClick={() => void saveAndSend()}>
                {saving ? <><IconGitSpin size={15} />Salvando e enviando…</> : <>Salvar e enviar <span className="git-term">(commit + push)</span></>}
              </button>
            </>
          ) : prep?.ok && files.length > 0 ? (
            <button type="button" className="git-btn primary" disabled={!canSave} onClick={() => void save()}>
              {saving ? <><IconGitSpin size={15} />Salvando…</> : <>Salvar <span className="git-term">(commit)</span></>}
            </button>
          ) : (
            <button type="button" className="git-btn" onClick={onClose}>Fechar</button>
          )}
        </div>
      </div>
    </div>
  )
}
