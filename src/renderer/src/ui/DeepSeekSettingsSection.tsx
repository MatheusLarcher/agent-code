import { useState } from 'react'
import type { AppConfig } from '@shared/ipc'
import { RevealButton } from './RevealButton'
import { SalvoAviso, useCampoSalvo } from './settings/CampoSalvo'
import type { DeepPartial } from './settings/useSettingsConfig'

/** Configurações → DeepSeek: interruptor + chave. O interruptor grava na hora; a
 *  chave, ao sair do campo ou no Enter, e só se mudou. */
export function DeepSeekSettingsSection({
  cfg,
  setCfg,
  patchConfig,
  loaded
}: {
  cfg: AppConfig
  setCfg: (update: (c: AppConfig) => AppConfig) => void
  /** Grava só o campo alterado (o patchConfig das Configurações). */
  patchConfig: (patch: DeepPartial<AppConfig>) => Promise<void>
  loaded: boolean
}): JSX.Element {
  const [showKey, setShowKey] = useState(false)
  const chave = useCampoSalvo(cfg.deepseek.apiKey, (apiKey) => {
    setCfg((c) => ({ ...c, deepseek: { ...c.deepseek, apiKey } }))
    return patchConfig({ deepseek: { apiKey } })
  })
  return (
    <section className="settings-section">
      <div className="settings-row">
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={cfg.deepseek.enabled}
            disabled={!loaded}
            onChange={(e) => {
              const enabled = e.target.checked
              setCfg((c) => ({ ...c, deepseek: { ...c.deepseek, enabled } }))
              void patchConfig({ deepseek: { enabled } })
            }}
          />
          <span>
            <strong>DeepSeek</strong>
            <span className="settings-desc">
              Adiciona o DeepSeek V4.1 Flash ao seletor de modelo, cobrado por uso na sua conta DeepSeek. Os ajudantes
              do app continuam na sua conta Claude.
            </span>
          </span>
        </label>
      </div>

      <label className="settings-field">
        <span className="settings-field-label">
          API key da DeepSeek <SalvoAviso salvo={chave.salvo} />
        </span>
        <div className="settings-key-row">
          <input
            className="settings-input"
            type={showKey ? 'text' : 'password'}
            value={chave.valor}
            placeholder="Cole a key de platform.deepseek.com → API keys"
            autoComplete="off"
            spellCheck={false}
            disabled={!loaded}
            aria-label="API key da DeepSeek"
            onChange={(e) => chave.mudar(e.target.value)}
            onBlur={chave.confirmar}
            onKeyDown={chave.aoTeclar}
          />
          <RevealButton shown={showKey} onToggle={() => setShowKey((v) => !v)} />
        </div>
        {cfg.deepseek.enabled && !chave.valor.trim() && (
          <span className="settings-warn">Informe a API key para o DeepSeek aparecer no seletor.</span>
        )}
        <span className="settings-hint">
          <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
            Gerar chave
          </a>{' '}
          em platform.deepseek.com. A chave fica salva só neste computador.
        </span>
      </label>
    </section>
  )
}
