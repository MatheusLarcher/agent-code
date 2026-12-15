import { useEffect, useState } from 'react'
import type { CacheInfo } from '@shared/ipc'
import { BackupsSection } from '../BackupsSection'
import { ImportarConversasField } from '../ImportarConversasField'
import { MemoryDataSection } from '../MemoryDataSection'
import { PostgresSettingsSection } from '../PostgresSettingsSection'
import { BackupCard } from '../backup/BackupCard'
import { Avancado } from './Avancado'
import { PastaMemorias } from './PastaMemorias'

/**
 * Aba Backup e Dados: o backup em primeiro lugar, depois o cofre. O banco na
 * nuvem e os backups antigos do banco (.dump) ficam recolhidos em Avançado —
 * os antigos só aparecem se existir algum. A pasta de dados é fixa;
 * a das memórias o usuário pode escolher (PastaMemorias).
 */
export function DadosTab(): JSX.Element {
  const [cache, setCache] = useState<CacheInfo | null>(null)
  const [oldDumps, setOldDumps] = useState(0)

  useEffect(() => {
    void window.api.getCacheInfo().then(setCache)
    void window.api
      .listDatabaseBackups()
      .then((list) => setOldDumps(list.items.length))
      .catch(() => setOldDumps(0))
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

      <BackupCard />

      {cache && <PastaMemorias cache={cache} />}

      <MemoryDataSection />

      <Avancado titulo="Banco na Nuvem">
        <PostgresSettingsSection />
        <ImportarConversasField />
      </Avancado>

      {oldDumps > 0 && (
        <Avancado titulo="Backups Antigos do Banco" resumo={`${oldDumps}`}>
          <span className="settings-hint">
            Cópias do banco feitas pelas versões anteriores do app. Continuam podendo ser restauradas; os backups novos
            ficam no cartão Backup, acima.
          </span>
          <BackupsSection />
        </Avancado>
      )}
    </>
  )
}
