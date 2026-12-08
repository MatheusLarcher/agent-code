import { SkillCatalogSection } from '../SkillCatalogSection'
import { PonytailSection } from './PonytailSection'
import { useSettingsConfig } from './useSettingsConfig'

/** Aba Skills: o botão do Ponytail e as skills por categoria com o nível de cada uma. */
export function SkillsTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, ready } = useSettingsConfig()
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <PonytailSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
      <SkillCatalogSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
    </fieldset>
  )
}
