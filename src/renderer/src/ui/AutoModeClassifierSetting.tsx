import type { Dispatch, SetStateAction } from 'react'
import {
  AUTO_MODE_CLASSIFIER_MODELS,
  DEFAULT_AUTO_MODE_CLASSIFIER_MODEL,
  type AppConfig,
  type AutoModeClassifierModel
} from '@shared/ipc'
import { Avancado } from './settings/Avancado'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava só o campo alterado (o patchConfig das Configurações). */
  patchConfig: (patch: { autoModeClassifierModel: AutoModeClassifierModel }) => Promise<void>
}

/**
 * O classificador do modo automático (aba Modelos e contas). Hoje só as sessões
 * do PO com ferramentas rodam em modo automático; o chat normal pergunta.
 * O modelo fica em "Avançado": quase ninguém precisa trocar.
 */
export function AutoModeClassifierSetting({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const value = cfg.autoModeClassifierModel ?? DEFAULT_AUTO_MODE_CLASSIFIER_MODEL
  const label = AUTO_MODE_CLASSIFIER_MODELS.find((m) => m.id === value)?.label ?? value

  return (
    <section className="settings-section">
      <div className="settings-switch-text">
        <strong>Permissões no Modo Automático</strong>
        <span className="settings-desc">
          Nas conversas em modo automático, um modelo decide se cada ação do agente pode rodar sem perguntar a você.
        </span>
      </div>
      <Avancado resumo={label}>
        <div className="settings-row">
          <span>
            <strong>Modelo que decide</strong>
            <span className="settings-desc">Em Automático, o Claude escolhe o modelo.</span>
          </span>
          <select
            className="settings-input"
            aria-label="Modelo do classificador do modo automático"
            value={value}
            onChange={(event) => {
              const autoModeClassifierModel = event.target.value as AutoModeClassifierModel
              setCfg((c) => ({ ...c, autoModeClassifierModel }))
              void patchConfig({ autoModeClassifierModel })
            }}
          >
            {AUTO_MODE_CLASSIFIER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </Avancado>
    </section>
  )
}
