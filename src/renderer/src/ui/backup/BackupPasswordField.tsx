import { useEffect, useState } from 'react'
import { BACKUP_PASSWORD_MIN_CHARS, type BackupPasswordResult, type BackupPasswordStatus } from '@shared/backupPassword'
import { useUI } from '../UiProvider'

type Mode = 'nenhum' | 'trocar' | 'remover'

/**
 * Senha do backup — a mesma que protege o cofre (uma senha só). Com ela os
 * arquivos saem protegidos (.zip.acenc) e o cofre vai protegido para o banco.
 * Este computador guarda só a chave que sai dela, selada pelo sistema.
 */
export function BackupPasswordField({ onChanged }: { onChanged?: () => void }): JSX.Element | null {
  const { notify } = useUI()
  const [status, setStatus] = useState<BackupPasswordStatus | null>(null)
  const [mode, setMode] = useState<Mode>('nenhum')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = (): void => void window.api.backupPasswordStatus().then(setStatus).catch(() => setStatus(null))
  useEffect(load, [])

  if (!status) return null

  const reset = (): void => {
    setMode('nenhum')
    setCurrent('')
    setNext('')
    setRepeat('')
    setError('')
  }

  const run = async (action: () => Promise<BackupPasswordResult>, done: string): Promise<void> => {
    setBusy(true)
    setError('')
    const result = await action().catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    setBusy(false)
    if (!result.ok) return setError(result.error)
    reset()
    load()
    onChanged?.()
    notify('sucesso', done)
  }

  const short = next.length < BACKUP_PASSWORD_MIN_CHARS
  const mismatch = repeat.length > 0 && repeat !== next
  const creating = !status.set || status.pendingRestore

  if (!status.canStore && !status.set) {
    return (
      <div className="bk-password">
        <span className="settings-field-label">Senha do Backup</span>
        <span className="settings-hint">
          Este computador não consegue guardar a senha com segurança (o cofre de senhas do sistema não está disponível). Os
          backups saem sem senha.
        </span>
      </div>
    )
  }

  return (
    <div className="bk-password">
      <span className="settings-field-label">Senha do Backup</span>
      <span className="settings-hint">
        {status.pendingRestore
          ? 'As chaves do cofre que estão no banco estão protegidas. Digite a senha do backup para abri-las neste computador.'
          : status.set
            ? 'Os backups saem protegidos por senha. É a mesma senha que abre o cofre em outro computador.'
            : 'Sem senha, qualquer pessoa com acesso à pasta dos backups consegue abrir os arquivos. Com ela, eles saem protegidos, e a mesma senha abre o cofre em outro computador.'}{' '}
        <strong>Se você esquecer a senha, os backups protegidos não abrem.</strong>
      </span>

      {creating && (
        <form
          className="bk-password-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (status.pendingRestore) void run(() => window.api.backupPasswordSet(next), 'Cofre aberto neste computador.')
            else if (!short && !mismatch && repeat === next) void run(() => window.api.backupPasswordSet(next), 'Senha do backup criada. Os próximos backups saem protegidos.')
          }}
        >
          <input
            className="settings-input"
            type="password"
            autoComplete={status.pendingRestore ? 'current-password' : 'new-password'}
            placeholder={`Pelo menos ${BACKUP_PASSWORD_MIN_CHARS} caracteres`}
            aria-label="Senha do backup"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          {!status.pendingRestore && (
            <input
              className="settings-input"
              type="password"
              autoComplete="new-password"
              placeholder="Repita a senha"
              aria-label="Repita a senha do backup"
              value={repeat}
              onChange={(event) => setRepeat(event.target.value)}
            />
          )}
          <button
            className="btn"
            type="submit"
            disabled={busy || (status.pendingRestore ? next.length === 0 : short || repeat !== next)}
          >
            {busy ? 'Salvando…' : status.pendingRestore ? 'Abrir o Cofre' : 'Criar Senha'}
          </button>
        </form>
      )}

      {!creating && mode === 'nenhum' && (
        <div className="settings-row bk-actions">
          <button className="btn ghost" type="button" onClick={() => setMode('trocar')}>
            Trocar Senha
          </button>
          <button className="btn ghost" type="button" onClick={() => setMode('remover')}>
            Remover Senha
          </button>
        </div>
      )}

      {!creating && mode !== 'nenhum' && (
        <form
          className="bk-password-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (mode === 'trocar' && !short && repeat === next) {
              void run(() => window.api.backupPasswordChange(current, next), 'Senha do backup trocada. Os próximos backups usam a senha nova.')
            }
            if (mode === 'remover') void run(() => window.api.backupPasswordRemove(current), 'Senha removida. Os próximos backups saem sem senha.')
          }}
        >
          <input
            className="settings-input"
            type="password"
            autoComplete="current-password"
            placeholder="Senha atual"
            aria-label="Senha atual do backup"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          {mode === 'trocar' && (
            <>
              <input
                className="settings-input"
                type="password"
                autoComplete="new-password"
                placeholder={`Senha nova, pelo menos ${BACKUP_PASSWORD_MIN_CHARS} caracteres`}
                aria-label="Senha nova do backup"
                value={next}
                onChange={(event) => setNext(event.target.value)}
              />
              <input
                className="settings-input"
                type="password"
                autoComplete="new-password"
                placeholder="Repita a senha nova"
                aria-label="Repita a senha nova do backup"
                value={repeat}
                onChange={(event) => setRepeat(event.target.value)}
              />
            </>
          )}
          {mode === 'remover' && (
            <span className="settings-hint">Os backups que já existem continuam protegidos pela senha de agora; guarde-a.</span>
          )}
          <div className="settings-row bk-actions">
            <button className="btn ghost" type="button" onClick={reset}>
              Cancelar
            </button>
            <button
              className={`btn ${mode === 'remover' ? 'danger-btn' : ''}`}
              type="submit"
              disabled={busy || !current || (mode === 'trocar' && (short || repeat !== next))}
            >
              {busy ? 'Salvando…' : mode === 'trocar' ? 'Trocar Senha' : 'Remover Senha'}
            </button>
          </div>
        </form>
      )}

      {creating && !status.pendingRestore && mismatch && <span className="settings-hint">As duas senhas estão diferentes.</span>}
      {mode === 'trocar' && mismatch && <span className="settings-hint">As duas senhas novas estão diferentes.</span>}
      {error && (
        <span className="settings-hint bk-error" role="alert">
          {error}
        </span>
      )}
    </div>
  )
}
