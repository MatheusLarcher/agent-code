import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconWarning } from '../../components/Icons'
import { RestoreDialog } from './RestoreDialog'
import { useBackupStatus } from './useBackupStatus'
import './backup.css'

/**
 * O que o backup mostra fora das Configurações: a faixa de aviso (sem pasta
 * escolhida, falhando, pasta inacessível) e, na primeira abertura, as
 * boas-vindas "Começar do zero" / "Tenho um backup".
 */
export function BackupOverlay({ onOpenSettings }: { onOpenSettings: () => void }): JSX.Element | null {
  const { status, refresh } = useBackupStatus()
  const [welcome, setWelcome] = useState(false)
  const [restoring, setRestoring] = useState(false)

  useEffect(() => {
    void Promise.resolve()
      .then(() => window.api.backupWelcome())
      .then((result) => setWelcome(result.show === true))
      .catch(() => undefined)
  }, [])

  const finishWelcome = (): void => {
    setWelcome(false)
    void window.api.backupWelcomeDone().catch(() => undefined)
  }

  const snooze = async (): Promise<void> => {
    await window.api.backupSnooze().catch(() => undefined)
    void refresh()
  }

  const notice = status?.notice ?? null

  return (
    <>
      {notice && !welcome && !restoring && (
        <div className={`bk-notice bk-notice-${notice.kind}`} role="status">
          <IconWarning size={14} />
          <span className="bk-notice-text">{notice.message}</span>
          <button className="bk-notice-btn primary" type="button" onClick={onOpenSettings}>
            {notice.kind === 'falhando' ? 'Ver Backup' : 'Escolher Pasta'}
          </button>
          {notice.snoozable && (
            <button className="bk-notice-btn" type="button" onClick={() => void snooze()}>
              Lembrar em 7 Dias
            </button>
          )}
        </div>
      )}

      {welcome &&
        !restoring &&
        createPortal(
          <div className="modal-overlay">
            <div className="modal-card bk-welcome" role="dialog" aria-modal="true" aria-labelledby="bk-welcome-title">
              <h3 className="modal-title" id="bk-welcome-title">
                Bem-vindo ao Agent Code
              </h3>
              <p className="modal-message">Este computador ainda não tem conversas nem memórias. Você já usava o Agent Code em outro lugar?</p>
              <div className="bk-welcome-choices">
                <button className="bk-choice" type="button" onClick={finishWelcome}>
                  <strong>Começar do Zero</strong>
                  <span>Abre o app vazio. Dá para restaurar um backup depois, em Configurações › Backup e Dados.</span>
                </button>
                <button
                  className="bk-choice"
                  type="button"
                  onClick={() => {
                    finishWelcome()
                    setRestoring(true)
                  }}
                >
                  <strong>Tenho um Backup</strong>
                  <span>Aponte o arquivo ou a pasta do backup e escolha o que trazer.</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {restoring && <RestoreDialog onClose={() => setRestoring(false)} />}
    </>
  )
}
