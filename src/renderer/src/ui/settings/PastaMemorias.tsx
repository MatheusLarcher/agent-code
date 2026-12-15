import { useState } from 'react'
import type { CacheInfo } from '@shared/ipc'
import { useUI } from '../UiProvider'

/**
 * Backup e dados → Pasta das memórias: onde ficam os arquivos .md das memórias
 * (o app inteiro e o bibliotecário usam esta pasta). Trocar vale ao reabrir o
 * app; as memórias já salvas vão junto, porque o banco é a fonte e o app as
 * regrava na pasta nova.
 */
export function PastaMemorias({ cache }: { cache: CacheInfo }): JSX.Element | null {
  const { notify } = useUI()
  const [proxima, setProxima] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  if (typeof window.api.pastaMemorias !== 'function') return null

  const trocar = async (acao: 'escolher' | 'padrao'): Promise<void> => {
    setOcupado(true)
    try {
      const r = await window.api.pastaMemorias!(acao)
      if (r.ok && r.pasta) setProxima(r.pasta)
      if (r.message) notify(r.ok ? 'sucesso' : 'aviso', r.message)
    } catch {
      notify('erro', 'Não foi possível trocar a pasta das memórias. Tente de novo.')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section className="settings-section">
      <span className="settings-field-label">Pasta das memórias</span>
      <span className="settings-hint">
        Onde ficam as suas memórias, um arquivo para cada uma. O bibliotecário organiza tudo dentro desta pasta. Ao
        trocar, as memórias já salvas vão junto.
      </span>
      <span className="settings-hint">
        Agora: <code>{cache.memoriesDir}</code>
      </span>
      {proxima && proxima !== cache.memoriesDir && (
        <span className="settings-warn" role="status">
          Reabra o app para usar a pasta nova: {proxima}
        </span>
      )}
      <div className="settings-actions">
        <button className="btn" type="button" disabled={ocupado} onClick={() => void trocar('escolher')}>
          Escolher outra pasta
        </button>
        {cache.memoriesDirChosen && (
          <button className="btn ghost" type="button" disabled={ocupado} onClick={() => void trocar('padrao')}>
            Voltar para a pasta padrão
          </button>
        )}
      </div>
    </section>
  )
}
