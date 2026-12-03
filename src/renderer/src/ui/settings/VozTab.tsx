import { VoiceSettingsSection } from '../VoiceSettingsSection'
import { useSettingsConfig } from './useSettingsConfig'

/** Aba Voz: a voz da leitura e o ditado, os dois rodando neste computador. */
export function VozTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, loaded, ready } = useSettingsConfig()
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <VoiceSettingsSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} loaded={loaded} />
    </fieldset>
  )
}
