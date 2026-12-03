import { useEffect, useState } from 'react'
import type { CacheInfo } from '@shared/ipc'
import { BackupsSection } from '../BackupsSection'
import { MemoryDataSection } from '../MemoryDataSection'
import { PostgresSettingsSection } from '../PostgresSettingsSection'

/** Aba Backup e dados: as memórias, o banco e os backups. A pasta de dados é
 *  local e fixa (não há mais o que escolher). */
export function DadosTab(): JSX.Element {
  const [cache, setCache] = useState<CacheInfo | null>(null)

  useEffect(() => {
    void window.api.getCacheInfo().then(setCache)
  }, [])

  return (
    <>
      {cache?.transitionError && (
        <section className="settings-section" role="alert">
          <span className="settings-warn">
            Não foi possível copiar seus dados para este computador ({cache.transitionError}). O app continua
            usando a pasta antiga, {cache.dir}, e tenta de novo na próxima abertura.
          </span>
        </section>
      )}

      <MemoryDataSection />

      <PostgresSettingsSection />

      <BackupsSection />
    </>
  )
}
