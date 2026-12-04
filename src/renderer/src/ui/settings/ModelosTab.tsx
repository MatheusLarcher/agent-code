import { useEffect, useState } from 'react'
import type { CodexStatus } from '@shared/ipc'
import { AutoModeClassifierSetting } from '../AutoModeClassifierSetting'
import { ClaudeAccountsSection } from '../ClaudeAccountsSection'
import { DeepSeekSettingsSection } from '../DeepSeekSettingsSection'
import { KimiSettingsSection } from '../KimiSettingsSection'
import { RevealButton } from '../RevealButton'
import { useUI } from '../UiProvider'
import { SalvoAviso, useCampoSalvo } from './CampoSalvo'
import { TypeSafeSection } from './TypeSafeSection'
import { useSettingsConfig } from './useSettingsConfig'

interface Props {
  /** Por que as Configurações abriram nesta aba: destaca as contas ou o TypeSafe. */
  focus?: 'typesafe' | 'accounts' | null
}

/** Aba Modelos e contas: de onde vêm os modelos do seletor e as chaves de cada serviço. */
export function ModelosTab({ focus }: Props): JSX.Element {
  const { notify } = useUI()
  const { cfg, setCfg, patchConfig, loaded, ready } = useSettingsConfig()
  const [codex, setCodex] = useState<CodexStatus>({ connected: false })
  const [codexBusy, setCodexBusy] = useState(false)
  const [showOllamaKey, setShowOllamaKey] = useState(false)

  useEffect(() => {
    void window.api.codexStatus().then(setCodex)
  }, [])

  const connectCodex = async (): Promise<void> => {
    setCodexBusy(true)
    try {
      const result = await window.api.codexLogin()
      if (result.ok) {
        setCodex(await window.api.codexStatus())
        notify('sucesso', 'Conectado com o ChatGPT.')
      } else {
        notify('erro', 'Não foi possível conectar com o ChatGPT. Tente novamente.')
      }
    } finally {
      setCodexBusy(false)
    }
  }

  const disconnectCodex = async (): Promise<void> => {
    await window.api.codexLogout()
    setCodex({ connected: false })
    notify('aviso', 'Desconectado do ChatGPT.')
  }

  const ollamaKey = useCampoSalvo(cfg.ollama.apiKey, (apiKey) => {
    setCfg((c) => ({ ...c, ollama: { ...c.ollama, apiKey } }))
    return patchConfig({ ollama: { apiKey } })
  })

  return (
    <>
      <ClaudeAccountsSection highlight={focus === 'accounts'} />

      <section className={`settings-section ${codex.connected ? 'settings-connected' : ''}`}>
        <div className="settings-row">
          <span>
            <strong>GPT (assinatura do ChatGPT)</strong>
            <span className="settings-desc">
              Adiciona os modelos GPT ao seletor de modelo, usando a cota da sua assinatura do ChatGPT. É experimental:
              pode parar de funcionar se a OpenAI mudar algo.
            </span>
          </span>
        </div>
        <div className="settings-row">
          {codex.connected ? (
            <>
              <span className="settings-hint">
                <span className="settings-status-dot" aria-hidden="true" />
                Conectado{codex.email ? ` como ${codex.email}` : ''}
                {codex.planType ? ` (plano ${codex.planType})` : ''}.
              </span>
              <button className="btn ghost" type="button" onClick={disconnectCodex} disabled={codexBusy}>
                Desconectar
              </button>
            </>
          ) : (
            <button className="btn primary" type="button" onClick={connectCodex} disabled={codexBusy}>
              {codexBusy ? 'Conectando…' : 'Conectar com ChatGPT'}
            </button>
          )}
        </div>
      </section>

      <fieldset className="settings-fieldset" disabled={!ready}>
        <section className="settings-section">
          <div className="settings-row">
            <label className="settings-toggle">
              <input
                type="checkbox"
                checked={cfg.ollama.enabled}
                disabled={!loaded}
                onChange={(e) => {
                  const enabled = e.target.checked
                  setCfg((c) => ({ ...c, ollama: { ...c.ollama, enabled } }))
                  void patchConfig({ ollama: { enabled } })
                }}
              />
              <span>
                <strong>Ollama Cloud</strong>
                <span className="settings-desc">
                  Adiciona os modelos do Ollama Cloud ao seletor de modelo, usando a sua chave. Alguns deles exigem
                  assinatura do Ollama.
                </span>
              </span>
            </label>
          </div>

          <label className="settings-field">
            <span className="settings-field-label">
              API key do Ollama <SalvoAviso salvo={ollamaKey.salvo} />
            </span>
            <div className="settings-key-row">
              <input
                className="settings-input"
                type={showOllamaKey ? 'text' : 'password'}
                value={ollamaKey.valor}
                placeholder="Cole a key de ollama.com → Settings → Keys"
                autoComplete="off"
                spellCheck={false}
                disabled={!loaded}
                aria-label="API key do Ollama"
                onChange={(e) => ollamaKey.mudar(e.target.value)}
                onBlur={ollamaKey.confirmar}
                onKeyDown={ollamaKey.aoTeclar}
              />
              <RevealButton shown={showOllamaKey} onToggle={() => setShowOllamaKey((v) => !v)} />
            </div>
            {cfg.ollama.enabled && !ollamaKey.valor.trim() && (
              <span className="settings-warn">Informe a API key para os modelos do Ollama aparecerem no seletor.</span>
            )}
            <span className="settings-hint">
              Gere em ollama.com → ícone de perfil → Settings → Keys. A chave fica salva só neste computador.
            </span>
          </label>
        </section>

        <DeepSeekSettingsSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} loaded={loaded} />

        <KimiSettingsSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} loaded={loaded} />

        <TypeSafeSection destacar={focus === 'typesafe'} gptConectado={codex.connected} />

        <AutoModeClassifierSetting cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
      </fieldset>
    </>
  )
}
