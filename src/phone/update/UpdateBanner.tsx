/** Aviso de versão nova ao abrir o app (APK): "Atualizar" baixa o APK do PC, "Depois" some até a próxima abertura. */
import { useEffect } from 'react'
import { useStore } from '../core/store'
import { checkUpdate, dismissUpdate, startUpdate, update } from './appUpdate'

export function UpdateBanner(): JSX.Element | null {
  const s = useStore(update, (x) => x)
  useEffect(() => void checkUpdate(true), [])
  if (s.status !== 'available' || s.dismissed) return null
  return (
    <div className="update-banner" role="status">
      <span className="update-text">Nova versão {s.latest} disponível</span>
      <button type="button" className="update-now" onClick={startUpdate}>Atualizar</button>
      <button type="button" className="update-later" onClick={dismissUpdate}>Depois</button>
    </div>
  )
}
