/**
 * Os Assistentes no painel da direita. A aba das Configurações lê a config pelo
 * contexto que só o SettingsModal montava — fora dele quebrava a tela. Aqui o
 * painel lê a config por conta própria e entrega o mesmo contexto.
 */
import { useUI } from '../ui/UiProvider'
import { AssistentesTab } from '../ui/settings/AssistentesTab'
import { SettingsConfigContext, useSettingsConfigState } from '../ui/settings/useSettingsConfig'

export function PainelAssistentes(): JSX.Element {
  const { notify } = useUI()
  const { loadError, ...config } = useSettingsConfigState((mensagem) => notify('erro', mensagem))
  return (
    <SettingsConfigContext.Provider value={config}>
      {loadError && (
        <p className="settings-warn" role="alert">
          Não foi possível ler as configurações: {loadError}.{' '}
          <button className="btn ghost" type="button" onClick={() => void config.reload()}>
            Tentar de novo
          </button>
        </p>
      )}
      <AssistentesTab />
    </SettingsConfigContext.Provider>
  )
}
