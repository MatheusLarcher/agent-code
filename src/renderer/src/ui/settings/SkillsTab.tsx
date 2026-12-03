import { SkillCatalogSection } from '../SkillCatalogSection'
import { useSettingsConfig } from './useSettingsConfig'

/** Aba Skills: as skills por categoria e o nível de cada uma. */
export function SkillsTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, ready } = useSettingsConfig()
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <SkillCatalogSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
    </fieldset>
  )
}
