import { useEffect, useMemo, useRef, useState } from 'react'
import { deterministicCommitMessage, type GitPrepareSaveResult, type GitSaveFile } from '@shared/git'
import { useUI } from '../ui/UiProvider'
import { IconGitAlert, IconGitLock, IconGitSpin, IconGitX } from './GitIcons'
import { refreshGitState } from './gitStatusStore'
import {
  ASK_AGENT, askAgentMessage, BUSY_TEXT, BUSY_TITLE, KIND_LABEL, NOTE_LARGE, savedToast, whyBlocked
} from './gitSaveTexts'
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

export function GitSaveDialog({ cwd, busy, allowLlm, convId, onClose, onAskAgent }: GitSaveDialogProps): JSX.Element {
  const { notify } = useUI()
  const [prep, setPrep] = useState<GitPrepareSaveResult | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [message, setMessage] = useState('')
  const [edited, setEdited] = useState(false)
  const editedRef = useRef(false)
  editedRef.current = edited
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [suggesting, setSuggesting] = useState(false)
  const alive = useRef(true)
  useEffect(() => () => void (alive.current = false), [])

  const files: GitSaveFile[] = prep?.ok ? prep.files : []
  const selectable = useMemo(() => files.filter((f) => !f.blocked), [files])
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

  const ask = (file: GitSaveFile): void => {
    onClose()
    onAskAgent(cwd, askAgentMessage(file))
  }

  const canSave = !!prep?.ok && selected.length > 0 && message.trim().length > 0 && !saving
  return (
    <div className="modal-overlay" onClick={() => !saving && onClose()}>
      <div className="modal-card git-modal" role="dialog" aria-modal="true" aria-labelledby="git-save-title" onClick={(e) => e.stopPropagation()}>
        <div className="git-modal-head">
          <h3 id="git-save-title">Salvar mudanças de {folderName(cwd)}</h3>
          <button type="button" className="git-x" aria-label="Fechar" data-tip="Fechar" disabled={saving} onClick={onClose}>
            <IconGitX />
          </button>
        </div>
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
          {!prep && <div className="git-waiting"><IconGitSpin />Vendo o que mudou…</div>}
          {prep && !prep.ok && (
            <div className="git-banner err" role="alert"><IconGitAlert /><div>{prep.error}</div></div>
          )}
          {prep?.ok && files.length === 0 && <p className="strong">Nada para salvar: nenhum arquivo alterado.</p>}
          {prep?.ok && files.length > 0 && (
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
                    <label className="git-file" key={f.path}>
                      <input type="checkbox" checked={checked.has(f.path)} disabled={saving} onChange={() => toggle(f.path)} />
                      <span className="col">
                        <span className="path" data-tip={f.path}>{f.path}</span>
                        {f.large && <span className="note">{NOTE_LARGE}</span>}
                      </span>
                      <span className="kind">{KIND_LABEL[f.kind]}</span>
                    </label>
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
        </div>
        <div className="git-modal-foot">
          {busy && prep?.ok && files.length > 0 ? (
            <>
              <button type="button" className="git-btn" disabled={saving} onClick={onClose}>Esperar terminar</button>
              <button type="button" className="git-btn primary" disabled={!canSave} onClick={() => void save()}>
                {saving ? <><IconGitSpin size={15} />Salvando…</> : 'Salvar mesmo assim'}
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
