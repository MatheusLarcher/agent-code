import { useEffect, useState } from 'react'
import type { CloudSyncStatus } from '@shared/cloudSync'
import { useUI } from './UiProvider'
import { ipcErrorMessage } from '../ipcError'

function resumo(status: CloudSyncStatus): string {
  switch (status.estado) {
    case 'desligado':
      return 'Desligada.'
    case 'aguardando':
      return status.erro ?? 'Esperando o banco abrir…'
    case 'sincronizando':
      return 'Sincronizando…'
    case 'erro':
      return `Não deu para falar com a nuvem: ${status.erro ?? 'erro desconhecido'}. Tenta de novo sozinha.`
    case 'ok': {
      const hora = status.ultimaEm ? new Date(status.ultimaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
      const mudou = [
        status.enviados && `${status.enviados} enviado(s)`,
        status.recebidos && `${status.recebidos} recebido(s)`,
        status.apagados && `${status.apagados} apagado(s)`
      ].filter(Boolean)
      const falhas = status.falhas ? ` ${status.falhas} item(ns) recusado(s), tenta de novo na próxima.` : ''
      return `Em dia às ${hora}${mudou.length ? ` — ${mudou.join(', ')}` : ''}.${falhas}`
    }
  }
}

/**
 * Configurações → Dados: o banco deste PC e o da nuvem ao mesmo tempo. O app
 * segue no local; a nuvem recebe tudo daqui e devolve o que outro PC mandou.
 */
export function CloudSyncRow({ hasConnection }: { hasConnection: boolean }): JSX.Element {
  const { notify } = useUI()
  const [status, setStatus] = useState<CloudSyncStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void window.api.getCloudSync().then((next) => !cancelled && setStatus(next))
    const off = window.api.onCloudSyncChanged((next) => !cancelled && setStatus(next))
    return () => {
      cancelled = true
      off()
    }
  }, [])

  const act = async (action: () => Promise<CloudSyncStatus>): Promise<void> => {
    setBusy(true)
    try {
      setStatus(await action())
    } catch (error) {
      notify('erro', ipcErrorMessage(error, 'Não deu para mudar a sincronização.'))
    } finally {
      setBusy(false)
    }
  }

  const on = status?.ligado ?? false
  return (
    <div className="cloud-sync">
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong className="settings-inline-title">Sincronizar com a nuvem</strong>
          <span className="settings-desc">
            Os dois bancos ao mesmo tempo: o app continua no deste PC, e tudo o que muda aqui vai para a nuvem; o que
            outro PC mandou para a nuvem chega aqui. Quando os dois mudam a mesma coisa, fica a versão mais recente.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          aria-label="Sincronizar com a nuvem"
          checked={on}
          disabled={!status || busy || (!on && !hasConnection)}
          onChange={(event) => void act(() => window.api.setCloudSync(event.target.checked))}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>
      {!on && !hasConnection && <div className="settings-hint">Para ligar, salve antes a conexão: ligue “Usar PostgreSQL na nuvem”, preencha e clique em Salvar — sem “Testar e continuar”.</div>}
      {on && status && (
        <div className={status.estado === 'erro' ? 'settings-warn' : 'settings-hint'} role="status">
          {resumo(status)}{' '}
          {status.estado !== 'sincronizando' && (
            <button className="btn ghost" type="button" disabled={busy} onClick={() => void act(() => window.api.syncCloudNow())}>
              Sincronizar agora
            </button>
          )}
        </div>
      )}
    </div>
  )
}
