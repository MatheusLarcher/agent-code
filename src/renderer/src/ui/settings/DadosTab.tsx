import { useEffect, useState } from 'react'
import type { CacheInfo } from '@shared/ipc'
import { BackupsSection } from '../BackupsSection'
import { MemoryDataSection } from '../MemoryDataSection'
import { PostgresSettingsSection } from '../PostgresSettingsSection'
import { useUI } from '../UiProvider'
import { useSettingsConfig } from './useSettingsConfig'

/** Aba Backup e dados: a pasta de dados, as memórias, o banco e os backups. */
export function DadosTab(): JSX.Element {
  const { notify } = useUI()
  const { reload } = useSettingsConfig()
  const [cache, setCache] = useState<CacheInfo | null>(null)

  useEffect(() => {
    void window.api.getCacheInfo().then(setCache)
  }, [])

  const changeCacheDir = async (): Promise<void> => {
    const next = await window.api.chooseCacheDir()
    if (!next) return
    setCache(next)
    // Re-read config from the newly selected folder so the screen reflects it.
    void reload()
    notify(
      'sucesso',
      `Pasta de dados movida para: ${next.dir}. Apenas memórias e skills foram sincronizadas/movidas; o banco de dados permanece local.`
    )
    window.dispatchEvent(new Event('agent-code-request-reload'))
  }

  return (
    <>
      <section className="settings-section">
        <label className="settings-field">
          <span className="settings-field-label">Salvar dados</span>
          <div className="settings-key-row">
            <input
              className="settings-input"
              type="text"
              value={cache?.dir ?? 'carregando…'}
              readOnly
              spellCheck={false}
              title={cache?.dir ?? ''}
            />
            <button className="btn ghost" type="button" onClick={changeCacheDir} disabled={!cache}>
              Trocar…
            </button>
          </div>
          <span className="settings-hint">
            Somente as memórias (.md), as skills e os backups do banco ficam neste local. As configurações, o token
            do Android e as conversas ficam armazenados localmente neste computador, fora da pasta sincronizada.
            Uma pasta <code>agent-code</code> é criada dentro do local selecionado. Se a pasta nova estiver
            vazia, as memórias e skills atuais são movidas para lá; se já tiver dados do Agent Code, eles
            são carregados.
          </span>
        </label>
      </section>

      <MemoryDataSection />

      <PostgresSettingsSection />

      <BackupsSection />
    </>
  )
}
