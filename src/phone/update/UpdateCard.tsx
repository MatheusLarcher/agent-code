/** Card "Atualização do app" nas Configurações (só no APK): versão instalada, verificar e atualizar. */
import { useEffect } from 'react'
import { isApk } from '../app/platform'
import { useStore } from '../core/store'
import { checkUpdate, installedVersion, startUpdate, update } from './appUpdate'

export function UpdateCard(): JSX.Element | null {
  const s = useStore(update, (x) => x)
  useEffect(() => {
    void installedVersion().then((v) => update.set({ installed: v }))
  }, [])
  if (!isApk()) return null
  const msg =
    s.status === 'checking' ? 'Verificando…'
    : s.status === 'available' ? `Nova versão ${s.latest} disponível`
    : s.status === 'current' ? 'Você já está na versão mais nova'
    : s.status === 'error' ? 'Não foi possível verificar'
    : ''
  return (
    <section className="cfg-card">
      <div className="cfg-card-title">Atualização do app</div>
      <div className="cfg-row"><span className="cfg-k">Versão instalada</span><span className="cfg-v">{s.installed ?? '—'}</span></div>
      {msg && <div className="cfg-row"><span className="cfg-k">Situação</span><span className="cfg-v">{msg}</span></div>}
      {s.status === 'available' ? (
        <button type="button" className="cfg-btn" onClick={startUpdate}>Atualizar agora</button>
      ) : (
        <button type="button" className="cfg-btn" disabled={s.status === 'checking'} onClick={() => void checkUpdate()}>Verificar atualização</button>
      )}
    </section>
  )
}
