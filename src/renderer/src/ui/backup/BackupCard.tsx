import { useCallback, useEffect, useState } from 'react'
import type { BackupArchiveId, BackupListDto, BackupPendingDto, BackupStatusDto } from '@shared/backup'
import { backupPendingSetupTask } from '@shared/setupTasks'
import { IconFolder, IconRefresh, IconSpinner, IconUpdate } from '../../components/Icons'
import { requestSetupTask } from '../../setup/setupAssistant'
import { Avancado } from '../settings/Avancado'
import { useUI } from '../UiProvider'
import { BackupPasswordField } from './BackupPasswordField'
import { RestoreDialog } from './RestoreDialog'
import { dayText, formatBytes, useBackupStatus, whenText } from './useBackupStatus'
import './backup.css'

const HEALTH_TEXT: Record<BackupStatusDto['health'], string> = {
  'em-dia': 'Em dia',
  atrasado: 'Atrasado',
  falhou: 'O último backup falhou',
  nunca: 'Nenhum backup ainda'
}

const ARCHIVE_TEXT: Record<BackupArchiveId, { label: string; hint: string }> = {
  conversas: { label: 'Conversas', hint: 'Conversas, quadro, planos e anexos' },
  restante: { label: 'Restante', hint: 'Memórias, cofre, configurações, skills e MCP' }
}

/** O cartão "Backup" da aba Backup e Dados: onde fica, como está, fazer agora, restaurar e a senha. */
export function BackupCard(): JSX.Element {
  const { notify, confirm } = useUI()
  const { status, refresh } = useBackupStatus()
  const [list, setList] = useState<BackupListDto | null>(null)
  const [running, setRunning] = useState(false)
  const [restoreFiles, setRestoreFiles] = useState<string[] | null>(null)

  const loadList = useCallback(async () => setList(await window.api.backupList().catch(() => null)), [])
  useEffect(() => {
    void loadList()
  }, [loadList, status?.lastSuccessAt, status?.destination])

  const runNow = async (): Promise<void> => {
    setRunning(true)
    const result = await window.api.backupRunNow().catch((e: unknown) => ({ ok: false as const, error: String(e) }))
    setRunning(false)
    if (result.ok) notify('sucesso', 'Backup feito.')
    else notify('erro', result.error)
    void refresh()
  }

  const choose = async (): Promise<void> => {
    const result = await window.api.backupChooseDestination().catch((e: unknown) => ({ ok: false as const, error: String(e) }))
    if (result === null) return
    if (result.ok) notify('sucesso', 'Pasta dos backups trocada. Os backups que já existiam foram levados para ela.')
    else notify('erro', result.error)
    void refresh()
  }

  const remove = async (id: string, label: string): Promise<void> => {
    const ok = await confirm({ title: 'Apagar Backup', message: `Apagar o backup de ${label}? Os arquivos dele saem da pasta.`, confirmLabel: 'Apagar', danger: true })
    if (!ok) return
    const result = await window.api.backupDelete(id)
    if (result.ok) notify('sucesso', 'Backup apagado.')
    else notify('erro', result.error)
    void loadList()
  }

  const install = (items: BackupPendingDto[]): void => {
    try {
      if (!requestSetupTask(backupPendingSetupTask(items))) throw new Error('o chat não está disponível agora')
      notify('sucesso', 'Abri um chat para o agente instalar o que faltou. Acompanhe por lá.')
    } catch (error) {
      notify('erro', `Não foi possível pedir a instalação: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const dismiss = async (id: string): Promise<void> => {
    await window.api.backupPendingDismiss(id).catch(() => undefined)
    void refresh()
  }

  if (!status) {
    return (
      <section className="settings-section">
        <span className="settings-hint">Carregando o backup…</span>
      </section>
    )
  }

  const busy = running || status.running !== null
  const sets = list?.sets ?? []

  return (
    <section className="settings-section bk-card" aria-labelledby="bk-card-title">
      <div className="bk-head">
        <h3 id="bk-card-title" className="bk-title">
          Backup
        </h3>
        <span className={`bk-health bk-health-${status.health}`} role="status">
          <span className="bk-dot" aria-hidden="true" />
          {status.running
            ? `Fazendo backup: ${status.running.step}`
            : `${HEALTH_TEXT[status.health]}${status.lastSuccessAt ? ` · último ${whenText(status.lastSuccessAt)}` : ''}`}
        </span>
      </div>

      <div className="bk-archives">
        {(['conversas', 'restante'] as const).map((archive) => {
          const file = status.lastFiles[archive]
          return (
            <div key={archive} className="bk-archive" data-tip={ARCHIVE_TEXT[archive].hint}>
              <span className="bk-archive-name">{ARCHIVE_TEXT[archive].label}</span>
              <span className="bk-archive-meta">{file ? `${formatBytes(file.sizeBytes)} · gravado ${whenText(file.at)}` : 'ainda não gravado'}</span>
            </div>
          )
        })}
      </div>

      {status.lastError && status.health === 'falhou' && (
        <span className="settings-hint bk-error" role="alert">
          {status.lastError.message}
        </span>
      )}

      <div className="bk-dest">
        <span className="settings-field-label">Pasta dos Backups</span>
        <span className="bk-path" data-tip={status.destination}>
          <bdi dir="ltr">{status.destination}</bdi>
        </span>
        <span className="settings-hint">
          {status.fallback
            ? 'A pasta escolhida não está acessível agora; os backups estão indo para a pasta padrão em Documentos até ela voltar.'
            : status.usingDefault
              ? 'Ainda em Documentos, no mesmo disco deste computador. Escolha uma pasta dentro do OneDrive ou do Google Drive para o backup sobreviver se o computador estragar.'
              : 'Todo dia, e depois de 30 minutos sem uso se algo mudou. Ficam os 7 backups mais recentes deste computador.'}
        </span>
      </div>

      <div className="settings-row bk-actions">
        <button className="btn primary" type="button" disabled={busy} onClick={() => void runNow()}>
          {busy ? <IconSpinner className="spinner" size={13} /> : <IconRefresh size={14} />} Fazer Backup Agora
        </button>
        <button className="btn ghost" type="button" disabled={busy} onClick={() => void choose()}>
          <IconFolder size={14} /> Escolher Pasta…
        </button>
        <button className="btn ghost" type="button" disabled={busy} onClick={() => setRestoreFiles([])}>
          <IconUpdate size={14} /> Restaurar de Um Arquivo…
        </button>
      </div>

      {status.pending.length > 0 && (
        <div className="bk-pending">
          <span className="settings-field-label">Falta Instalar</span>
          <span className="settings-hint">O backup restaurado usa estes programas, que não estão neste computador.</span>
          <ul>
            {status.pending.map((item) => (
              <li key={item.id} className="settings-list-row">
                <span className="settings-list-main" data-tip={item.command}>
                  {item.kind === 'plugin' ? 'Plugin' : item.kind === 'mcp' ? 'Ferramenta (MCP)' : 'Chave'} {item.name}
                </span>
                <button className="btn ghost" type="button" onClick={() => void dismiss(item.id)}>
                  Dispensar
                </button>
              </li>
            ))}
          </ul>
          {status.pending.some((item) => item.kind === 'mcp' || item.kind === 'plugin') && (
            <button className="btn" type="button" onClick={() => install(status.pending.filter((item) => item.kind === 'mcp' || item.kind === 'plugin'))}>
              Instalar para Mim
            </button>
          )}
        </div>
      )}

      <BackupPasswordField onChanged={() => void refresh()} />

      <Avancado titulo="Backups Guardados" resumo={list ? `${sets.length} · ${formatBytes(list.totalBytes)}` : undefined}>
        {!sets.length && <span className="settings-hint">Nenhum backup nesta pasta ainda.</span>}
        <div className="settings-list">
          {sets.map((set) => {
            const label = `${dayText(set.date)}${set.mine ? '' : ` (${set.machine})`}`
            return (
              <div className="settings-list-row" key={set.id}>
                <span className="settings-list-main">
                  {label}
                  {set.beforeRestore && <span className="bk-tag">antes de restaurar</span>}
                  <span className="settings-list-reason"> — {set.files.map((file) => ARCHIVE_TEXT[file.archive].label).join(' e ')}</span>
                </span>
                <span className="settings-list-meta">{formatBytes(set.totalBytes)}</span>
                <button className="btn ghost" type="button" onClick={() => setRestoreFiles(set.files.map((file) => file.path))}>
                  Restaurar
                </button>
                <button className="btn ghost" type="button" onClick={() => void remove(set.id, label)}>
                  Apagar
                </button>
              </div>
            )
          })}
        </div>
      </Avancado>

      {restoreFiles && <RestoreDialog initialFiles={restoreFiles} onClose={() => setRestoreFiles(null)} />}
    </section>
  )
}
