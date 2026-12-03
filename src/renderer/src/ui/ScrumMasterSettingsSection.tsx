import type { Dispatch, SetStateAction } from 'react'
import { PO_MODELS, scrumMasterConfig, type AppConfig, type ScrumMasterConfig } from '@shared/ipc'
import { IconClock } from '../components/Icons'
import { Avancado } from './settings/Avancado'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava só o campo alterado (o patchConfig das Configurações). */
  patchConfig: (patch: { board: { scrumMaster: Partial<ScrumMasterConfig> } }) => Promise<void>
}

/**
 * O Scrum Master (AppConfig.board.scrumMaster), logo depois do PO na aba Assistentes.
 * Desligado, nada acontece: nenhum marco, nenhuma consulta, nenhuma cobrança.
 * "Pode parar envios" saiu da tela: a config o lê sempre desligado (configData.ts).
 */
export function ScrumMasterSettingsSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const sm = scrumMasterConfig(cfg.board)
  const set = (patch: Partial<ScrumMasterConfig>): void => {
    setCfg((c) => ({ ...c, board: { ...c.board, scrumMaster: { ...scrumMasterConfig(c.board), ...patch } } }))
    void patchConfig({ board: { scrumMaster: patch } })
  }
  return (
    <section className={`settings-section settings-switch-section ${sm.enabled ? 'on' : ''}`}>
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconClock size={15} /> Scrum Master
          </strong>
          <span className="settings-desc">
            Cobra o agente, na própria conversa, quando uma etapa com prazo atrasa. Se o atraso passar do dobro do
            prazo, você recebe um aviso.
          </span>
        </span>
        <input className="switch-input" type="checkbox" checked={sm.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
        <span className="switch-visual" aria-hidden="true" />
      </label>
      {sm.enabled && (
        <Avancado resumo={PO_MODELS.find((m) => m.id === sm.model)?.label ?? sm.model}>
          <div className="settings-row">
            <span>
              <strong>Modelo do Scrum Master</strong>
              <span className="settings-desc">Ele só lê as respostas do agente e avalia o atraso.</span>
            </span>
            <select
              className="settings-input"
              aria-label="Modelo do Scrum Master"
              value={sm.model}
              onChange={(event) => set({ model: event.target.value })}
            >
              {PO_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </Avancado>
      )}
    </section>
  )
}
