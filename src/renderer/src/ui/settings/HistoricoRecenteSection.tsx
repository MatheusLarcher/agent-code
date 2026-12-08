import type { Dispatch, SetStateAction } from 'react'
import type { AppConfig } from '@shared/ipc'
import { IconUsers } from '../../components/Icons'
import type { DeepPartial } from './useSettingsConfig'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
}

/** Liga o [HISTORICO_RECENTE] (main/recentHistory.ts): vai só na primeira mensagem de cada conversa nova. */
export function HistoricoRecenteSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const ligado = cfg.historicoRecenteLigado === true

  const mudar = async (on: boolean): Promise<void> => {
    setCfg((c) => ({ ...c, historicoRecenteLigado: on }))
    try {
      await patchConfig({ historicoRecenteLigado: on })
    } catch {
      setCfg((c) => ({ ...c, historicoRecenteLigado: !on })) // o aviso de erro já saiu no patchConfig
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-switch-text">
        <strong>
          <IconUsers size={15} /> Histórico das outras conversas
        </strong>
        <span className="settings-desc">
          Ao começar uma conversa, o agente recebe os projetos com as conversas da última semana e o que você pediu hoje em
          todas elas, com o começo de cada resposta.
        </span>
      </div>
      <label className="settings-toggle">
        <input type="checkbox" checked={ligado} onChange={(event) => void mudar(event.target.checked)} />
        <span>
          <strong>Enviar o histórico ao agente</strong>
          <span className="settings-desc">Vale para as conversas novas. Deixa cada começo de conversa um pouco maior.</span>
        </span>
      </label>
    </section>
  )
}
