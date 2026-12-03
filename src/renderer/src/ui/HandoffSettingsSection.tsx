import type { Dispatch, SetStateAction } from 'react'
import type { AppConfig, HandoffConfig } from '@shared/ipc'
import { IconZap } from '../components/Icons'

interface Props {
  cfg: AppConfig
  setCfg: Dispatch<SetStateAction<AppConfig>>
  /** Grava só o campo alterado (o patchConfig das Configurações). */
  patchConfig: (patch: { handoff: Partial<HandoffConfig> }) => Promise<void>
}

/**
 * Os interruptores do "Enviar para implementação" (AppConfig.handoff), na aba
 * Assistentes. Valem para os handoffs e conversas de implementação NOVOS; desligar
 * não mexe no que já foi enviado.
 */
export function HandoffSettingsSection({ cfg, setCfg, patchConfig }: Props): JSX.Element {
  const set = (patch: Partial<HandoffConfig>): void => {
    setCfg((c) => ({ ...c, handoff: { ...c.handoff, ...patch } }))
    void patchConfig({ handoff: patch })
  }
  return (
    <section className={`settings-section settings-switch-section ${cfg.handoff.leituraGuiada ? 'on' : ''}`}>
      <label className="settings-switch-row">
        <span className="settings-switch-text">
          <strong>
            <IconZap size={15} /> Leitura guiada na implementação
          </strong>
          <span className="settings-desc">
            Nos próximos envios para implementação, o pedido abre com a lista dos arquivos a ler e a editar, e o agente
            abre todos de uma vez. O envio também ganha a opção Fast mode.
          </span>
        </span>
        <input
          className="switch-input"
          type="checkbox"
          checked={cfg.handoff.leituraGuiada}
          onChange={(event) => set({ leituraGuiada: event.target.checked })}
        />
        <span className="switch-visual" aria-hidden="true" />
      </label>
    </section>
  )
}
