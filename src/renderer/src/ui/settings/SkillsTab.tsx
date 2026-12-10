import { SkillCatalogSection } from '../SkillCatalogSection'
import { HistoricoRecenteSection } from './HistoricoRecenteSection'
import { PonytailSection } from './PonytailSection'
import { SugerirPlanejamentoSection } from './SugerirPlanejamentoSection'
import { useSettingsConfig } from './useSettingsConfig'

/** Aba Skills: o botão do Ponytail, o histórico das outras conversas, a sugestão de Planejamento e as skills por categoria com o nível de cada uma. */
export function SkillsTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, ready } = useSettingsConfig()
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <PonytailSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
      <HistoricoRecenteSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
      <SugerirPlanejamentoSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
      <SkillCatalogSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
    </fieldset>
  )
}
