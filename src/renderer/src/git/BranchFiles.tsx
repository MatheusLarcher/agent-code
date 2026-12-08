import { useEffect, useState } from 'react'
import type { GitFileDiff, GitFileStatus, GitOtherBranch, GitOtherFile } from '@shared/gitBranches'
import { extToLang, highlightCode } from '../components/CodeBlock'

const LABEL: Record<GitFileStatus, string> = { new: 'Novo', changed: 'Alterado', removed: 'Removido', renamed: 'Renomeado' }
const ICON: Record<GitFileStatus, JSX.Element> = {
  new: <path d="M8 5v6M5 8h6" />,
  changed: <circle cx="8" cy="8" r="2" fill="currentColor" />,
  removed: <path d="M5 8h6" />,
  renamed: <path d="M4.8 8h6M8.5 5.5 11 8l-2.5 2.5" />
}

function StatusIcon({ status }: { status: GitFileStatus }): JSX.Element {
  return (
    <svg className={`gb-st ${status}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={LABEL[status]}>
      <rect x="1.7" y="1.7" width="12.6" height="12.6" rx="3" />
      {ICON[status]}
    </svg>
  )
}

function Counts({ added, removed }: { added: number; removed: number }): JSX.Element {
  return (
    <span className="gb-counts">
      {added > 0 && <span className="add">+{added}</span>}
      {removed > 0 && <span className="del">−{removed}</span>}
    </span>
  )
}

interface ListProps {
  branch: GitOtherBranch
  selected: string | undefined
  onSelect(path: string): void
}

export function BranchFileList({ branch, selected, onSelect }: ListProps): JSX.Element {
  const conflicts = new Set(branch.conflicts ?? [])
  const onKeyDown = (event: React.KeyboardEvent<HTMLUListElement>): void => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const now = branch.files.findIndex((f) => f.path === selected)
    const next = Math.max(0, Math.min(branch.files.length - 1, now + (event.key === 'ArrowDown' ? 1 : -1)))
    onSelect(branch.files[next].path)
    event.currentTarget.querySelectorAll('button')[next]?.focus()
  }
  return (
    <div className="gb-files">
      <div className="gb-fhead">
        <span>{branch.fileCount} {branch.fileCount === 1 ? 'arquivo alterado' : 'arquivos alterados'}</span>
        <Counts added={branch.added} removed={branch.removed} />
      </div>
      <ul className="gb-list" aria-label="Arquivos alterados" onKeyDown={onKeyDown}>
        {branch.files.map((file) => {
          const cut = file.path.lastIndexOf('/')
          return (
            <li key={file.path}>
              <button type="button" className={`gb-file ${file.status}`} aria-current={file.path === selected || undefined} onClick={() => onSelect(file.path)}>
                <StatusIcon status={file.status} />
                <span className="gb-name">
                  <span>{file.path.slice(cut + 1)}</span>
                  <small>{file.from ? `era ${file.from}` : file.path.slice(0, Math.max(0, cut))}</small>
                </span>
                {conflicts.has(file.path) && <span className="gb-conflict">conflito</span>}
                <Counts added={file.added} removed={file.removed} />
              </button>
            </li>
          )
        })}
        {branch.fileCount > branch.files.length && <li className="gb-rest">e mais {branch.fileCount - branch.files.length}</li>}
      </ul>
      <div className="gb-legend">
        {(Object.keys(LABEL) as GitFileStatus[]).map((status) => (
          <span key={status}><StatusIcon status={status} />{LABEL[status]}</span>
        ))}
      </div>
    </div>
  )
}

function Code({ text, language }: { text: string; language: string }): JSX.Element {
  const html = language ? highlightCode(text, language) : null
  return html != null ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>
}

const Empty = ({ title, text }: { title: string; text: string }): JSX.Element => (
  <div className="gb-empty" aria-live="polite"><b>{title}</b>{text}</div>
)

/** O código de um arquivo: de outra branch ou, com `working`, as edições ainda não salvas (janela de salvar). */
export function BranchDiff({ cwd, branch, tip, file, working }: { cwd: string; branch: string; tip: string; file: GitOtherFile; working?: boolean }): JSX.Element {
  const key = `${working ? 'w' : branch}\0${tip}\0${file.path}`
  const [loaded, setLoaded] = useState<{ key: string; diff: GitFileDiff } | null>(null)
  useEffect(() => {
    if (file.binary) return
    let alive = true
    void (working ? window.api.gitWorkingDiff(cwd, file.path) : window.api.gitBranchDiff(cwd, branch, file.path, file.from))
      .catch((): GitFileDiff => ({ ok: false, hunks: [], truncated: false }))
      .then((diff) => { if (alive) setLoaded({ key, diff }) })
    return () => { alive = false }
  }, [key, cwd, branch, file.path, file.from, file.binary, working])
  const diff = loaded?.key === key ? loaded.diff : null
  const language = extToLang(file.path)

  const body = (): JSX.Element => {
    if (file.binary) return <Empty title="Arquivo binário" text="Não dá para mostrar o conteúdo." />
    if (!diff) return <Empty title="Carregando o código…" text="" />
    if (!diff.ok) return <Empty title="Não deu para ler este arquivo" text={working ? 'Feche a janela e abra de novo.' : 'Clique em Conferir agora e tente de novo.'} />
    if (!diff.hunks.length) {
      if (diff.truncated) return <Empty title="Arquivo grande demais" text="Peça ao agente para revisar este arquivo." />
      return file.status === 'renamed'
        ? <Empty title="Só mudou o nome" text="O conteúdo continua igual." />
        : <Empty title="Sem linhas alteradas" text="O arquivo está vazio ou só mudaram as permissões." />
    }
    return (
      <div className="gb-lines">
        {diff.hunks.map((hunk) => (
          <div key={hunk.head}>
            <div className="gb-hunk">{hunk.head}</div>
            {hunk.lines.map((line, i) => (
              <div className={`gb-line ${line.kind}`} key={i}>
                <span className="gb-no">{line.before}</span>
                <span className="gb-no">{line.after}</span>
                <span className="gb-mark">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''}</span>
                <Code text={line.text} language={language} />
              </div>
            ))}
          </div>
        ))}
        {diff.truncated && <div className="gb-hunk">Arquivo grande: mostrando só o começo.</div>}
      </div>
    )
  }

  return (
    <div className="gb-diff">
      <div className="gb-dhead">
        <b>{file.path}</b>
        <span className={`gb-tag ${file.status}`}>{LABEL[file.status]}</span>
        <Counts added={file.added} removed={file.removed} />
      </div>
      <div className="gb-scroll" tabIndex={0}>{body()}</div>
    </div>
  )
}
