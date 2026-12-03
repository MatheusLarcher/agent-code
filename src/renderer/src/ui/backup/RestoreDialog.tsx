import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { BACKUP_GROUP_IDS, BACKUP_GROUP_TEXT, type BackupGroupId, type BackupInspectionDto } from '@shared/backup'
import { IconFile, IconFolder, IconSpinner, IconWarning } from '../../components/Icons'
import { dayText, formatBytes } from './useBackupStatus'

/**
 * Restaurar um backup: o usuário aponta o arquivo (ou a pasta), vê o que ele
 * traz e marca os grupos. O app não procura backups sozinho.
 */

const ARCHIVE_LABEL = { conversas: 'Conversas', restante: 'Restante' } as const

/** "AgentCode-backup-2026-12-03_PC-conversas.zip" → "2026-12-03_PC" (os dois arquivos do mesmo backup). */
export function setKeyOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path
  return name.replace(/-(conversas|restante)\.zip(\.acenc)?$/i, '')
}

function setLabel(key: string): string {
  const match = /(?:antes-da-restauracao-)?(\d{4}-\d{2}-\d{2})(?:_(\d{2})(\d{2}))?_(.+)$/.exec(key)
  if (!match) return key
  const before = key.includes('antes-da-restauracao')
  return `${dayText(match[1])}${match[2] ? ` ${match[2]}:${match[3]}` : ''} · ${match[4]}${before ? ' · antes de uma restauração' : ''}`
}

function countsText(counts: BackupInspectionDto['files'][number]['counts']): string {
  const parts: string[] = []
  if (counts.conversations !== undefined) parts.push(`${counts.conversations} conversa${counts.conversations === 1 ? '' : 's'}`)
  if (counts.attachments) parts.push(`${counts.attachments} anexo${counts.attachments === 1 ? '' : 's'}`)
  if (counts.memories !== undefined) parts.push(`${counts.memories} memória${counts.memories === 1 ? '' : 's'}`)
  if (counts.skills) parts.push(`${counts.skills} skill${counts.skills === 1 ? '' : 's'}`)
  return parts.join(', ')
}

interface Props {
  /** Arquivos já escolhidos (lista de backups); vazio = o diálogo pede. */
  initialFiles?: string[]
  onClose: () => void
}

export function RestoreDialog({ initialFiles = [], onClose }: Props): JSX.Element {
  const [found, setFound] = useState<string[]>(initialFiles)
  const [setKey, setSetKey] = useState<string>(initialFiles[0] ? setKeyOf(initialFiles[0]) : '')
  const [inspection, setInspection] = useState<BackupInspectionDto | null>(null)
  const [password, setPassword] = useState('')
  const [groups, setGroups] = useState<BackupGroupId[]>([])
  const [phase, setPhase] = useState<'escolher' | 'lendo' | 'pronto' | 'restaurando' | 'feito'>(initialFiles.length ? 'lendo' : 'escolher')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const sets = useMemo(() => [...new Set(found.map(setKeyOf))], [found])
  const files = useMemo(() => found.filter((file) => setKeyOf(file) === setKey).slice(0, 2), [found, setKey])

  const inspect = async (pass?: string): Promise<void> => {
    if (!files.length) return
    setPhase('lendo')
    setError('')
    const result = await window.api.backupInspect(files, pass || undefined).catch(() => null)
    if (!result) {
      setError('Os arquivos não puderam ser lidos.')
      setPhase('escolher')
      return
    }
    setInspection(result)
    setGroups(BACKUP_GROUP_IDS.filter((group) => result.groups.includes(group)))
    setPhase('pronto')
  }

  useEffect(() => {
    if (files.length) void inspect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setKey, found])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && phase !== 'restaurando') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, onClose])

  const pick = async (kind: 'arquivo' | 'pasta'): Promise<void> => {
    setError('')
    const picked = await window.api.backupPickFiles(kind).catch(() => null)
    if (picked === null) return
    if (!picked.length) {
      setError('Nenhum backup do Agent Code nesta pasta. Os arquivos começam com "AgentCode-backup-".')
      return
    }
    setFound(picked)
    setSetKey(setKeyOf(picked[0]))
  }

  const restore = async (): Promise<void> => {
    setPhase('restaurando')
    setError('')
    const result = await window.api.backupRestore({ files, groups, password: password || undefined }).catch((e: unknown) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : String(e)
    }))
    if (!result.ok) {
      setError(result.error)
      setPhase('pronto')
      return
    }
    setDone(result.value.message)
    setPhase('feito')
  }

  const toggle = (group: BackupGroupId): void =>
    setGroups((current) => (current.includes(group) ? current.filter((g) => g !== group) : [...current, group]))

  const busy = phase === 'lendo' || phase === 'restaurando'
  const usable = inspection?.files.filter((file) => !file.error) ?? []

  return createPortal(
    <div className="modal-overlay bk-restore-overlay" onClick={busy || phase === 'feito' ? undefined : onClose}>
      <div className="modal-card bk-restore" role="dialog" aria-modal="true" aria-labelledby="bk-restore-title" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title" id="bk-restore-title">
          Restaurar Backup
        </h3>

        {phase === 'feito' ? (
          <p className="modal-message" role="status">
            {done}
          </p>
        ) : (
          <>
            {!found.length && (
              <p className="modal-message">
                Escolha o arquivo do backup (ou os dois do mesmo dia), ou a pasta onde eles estão: o app lista os backups que
                encontrar nela.
              </p>
            )}
            <div className="settings-row bk-actions">
              <button className="btn ghost" type="button" disabled={busy} onClick={() => void pick('arquivo')}>
                <IconFile size={14} /> Escolher Arquivo…
              </button>
              <button className="btn ghost" type="button" disabled={busy} onClick={() => void pick('pasta')}>
                <IconFolder size={14} /> Escolher Pasta…
              </button>
            </div>

            {sets.length > 1 && (
              <label className="bk-field">
                <span className="settings-field-label">Backup</span>
                <select className="settings-input" value={setKey} disabled={busy} onChange={(event) => setSetKey(event.target.value)}>
                  {sets.map((key) => (
                    <option key={key} value={key}>
                      {setLabel(key)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {phase === 'lendo' && (
              <span className="settings-hint" role="status">
                <IconSpinner className="spinner" size={13} /> Lendo o backup…
              </span>
            )}

            {inspection && phase !== 'lendo' && (
              <ul className="bk-files">
                {inspection.files.map((file) => (
                  <li key={file.path} className={file.error ? 'bk-file bad' : 'bk-file'}>
                    <span className="bk-file-name" data-tip={file.path}>
                      {file.archive ? ARCHIVE_LABEL[file.archive] : file.name}
                    </span>
                    <span className="bk-file-meta">
                      {file.error ??
                        [file.createdAt ? new Date(file.createdAt).toLocaleString('pt-BR') : '', file.machine, countsText(file.counts), formatBytes(file.sizeBytes)]
                          .filter(Boolean)
                          .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {inspection?.needsPassword && phase !== 'lendo' && (
              <form
                className="bk-password-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void inspect(password)
                }}
              >
                <input
                  className="settings-input"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Senha do backup"
                  aria-label="Senha do backup"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button className="btn" type="submit" disabled={!password}>
                  Abrir
                </button>
              </form>
            )}

            {phase !== 'lendo' && usable.length > 0 && (
              <fieldset className="bk-groups" disabled={busy}>
                <legend className="settings-field-label">O Que Restaurar</legend>
                {BACKUP_GROUP_IDS.map((group) => {
                  const available = inspection?.groups.includes(group) ?? false
                  return (
                    <label key={group} className={`bk-group ${available ? '' : 'off'}`}>
                      <input type="checkbox" checked={groups.includes(group)} disabled={!available} onChange={() => toggle(group)} />
                      <span>
                        <strong>{BACKUP_GROUP_TEXT[group].label}</strong>
                        <span className="settings-hint">
                          {available ? BACKUP_GROUP_TEXT[group].hint : 'Este grupo está no outro arquivo do backup, que não foi escolhido.'}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )}

            {phase !== 'lendo' && usable.length > 0 && (
              <p className="bk-warning">
                <IconWarning size={14} />
                <span>
                  O que está neste computador nos grupos marcados é substituído pelo backup. Antes, o app guarda uma cópia de
                  como tudo está agora. No fim, o app reinicia.
                </span>
              </p>
            )}
          </>
        )}

        {error && (
          <p className="settings-hint bk-error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-actions">
          {phase !== 'feito' && (
            <button className="btn ghost" type="button" disabled={phase === 'restaurando'} onClick={onClose}>
              Cancelar
            </button>
          )}
          {phase !== 'feito' && (
            <button
              className="btn primary"
              type="button"
              disabled={phase !== 'pronto' || !groups.length || !usable.length}
              onClick={() => void restore()}
            >
              {phase === 'restaurando' ? (
                <>
                  <IconSpinner className="spinner" size={13} /> Restaurando…
                </>
              ) : (
                'Restaurar'
              )}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
