import { AdminLinuxSection } from '../AdminLinuxSection'
import { ChromeControlSection } from '../ChromeControlSection'
import { GithubSection } from '../../github/GithubSection'
import { SuporteRemotoSection } from '../SuporteRemotoSection'
import { plataformaDaTela } from '../../plataforma'
import { IconMonitor, IconUnlock } from '../../components/Icons'
import { useSettingsConfig } from './useSettingsConfig'

interface Props {
  /** "Permitir tudo" e o controle do computador vivem no App: valem na hora, em todas as conversas. */
  skipPerms: boolean
  onToggleSkipPerms: (on: boolean) => void
  windowsControlEnabled: boolean
  onToggleWindowsControl: (on: boolean) => void
}

/** Aba Permissões: o que o agente pode fazer neste computador sem perguntar. */
export function PermissoesTab({ skipPerms, onToggleSkipPerms, windowsControlEnabled, onToggleWindowsControl }: Props): JSX.Element {
  const { ready } = useSettingsConfig()
  const plataforma = plataformaDaTela()
  return (
    // `fieldset disabled` trava todo controle da aba de uma vez enquanto a
    // config não foi lida: nada é gravado a partir dos padrões.
    <fieldset className="settings-fieldset" disabled={!ready}>
      <section className={`settings-section settings-switch-section ${skipPerms ? 'on' : ''}`}>
        <label className="settings-switch-row">
          <span className="settings-switch-text">
            <strong>
              <IconUnlock size={15} /> Permitir tudo
            </strong>
            <span className="settings-desc">
              O agente executa qualquer ação sem pedir confirmação, em todas as conversas. Use com cuidado.
            </span>
          </span>
          <input className="switch-input" type="checkbox" checked={skipPerms} onChange={(e) => onToggleSkipPerms(e.target.checked)} />
          <span className="switch-visual" aria-hidden="true" />
        </label>
      </section>

      {plataforma.controleJanelas && (
        <section className={`settings-section windows-control-section ${windowsControlEnabled ? 'on' : ''}`}>
          <label className="settings-switch-row">
            <span className="settings-switch-text">
              <strong>
                <IconMonitor size={15} /> Permitir controle do {plataforma.sistema === 'linux' ? 'computador' : 'Windows'}
              </strong>
              <span className="settings-desc">
                O agente vê as janelas e usa o mouse e o teclado em outros programas. Enquanto estiver ligado, um aviso
                fica sempre visível no app.
              </span>
              {plataforma.sistema === 'linux' && (
                <span className="settings-desc">
                  Na primeira vez, o KDE pede a sua autorização: confirme na janela do sistema.
                </span>
              )}
            </span>
            <input
              className="switch-input"
              type="checkbox"
              checked={windowsControlEnabled}
              onChange={(event) => onToggleWindowsControl(event.target.checked)}
            />
            <span className="switch-visual" aria-hidden="true" />
          </label>
        </section>
      )}

      <AdminLinuxSection />

      <ChromeControlSection />

      <GithubSection />

      <SuporteRemotoSection />
    </fieldset>
  )
}
