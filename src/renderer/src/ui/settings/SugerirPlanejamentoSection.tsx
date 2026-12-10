import type { Dispatch, SetStateAction } from 'react'
import type { AppConfig } from '@shared/ipc'
import { IconTask } from '../../components/Icons'
import type { DeepPartial } from './useSettingsConfig'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
}

/** Liga a sugestão de Planejamento (main/planSuggest.ts). Ausente numa config antiga vale como ligado. */
export function SugerirPlanejamentoSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const ligado = cfg.sugerirPlanejamento !== false

  const mudar = async (on: boolean): Promise<void> => {
    setCfg((c) => ({ ...c, sugerirPlanejamento: on }))
    try {
      await patchConfig({ sugerirPlanejamento: on })
    } catch {
      setCfg((c) => ({ ...c, sugerirPlanejamento: !on })) // o aviso de erro já saiu no patchConfig
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-switch-text">
        <strong>
          <IconTask size={15} /> Sugerir o Planejamento
        </strong>
        <span className="settings-desc">
          Num pedido grande, o agente pergunta antes de começar se você quer planejar. Você escolhe entre "Planejar" e
          "Fazer aqui".
        </span>
      </div>
      <label className="settings-toggle">
        <input type="checkbox" checked={ligado} onChange={(event) => void mudar(event.target.checked)} />
        <span>
          <strong>Sugerir o Planejamento em pedidos grandes</strong>
          <span className="settings-desc">Vale para as conversas novas. Planejamento, Central e tarefas do MCP nunca sugerem.</span>
        </span>
      </label>
    </section>
  )
}
