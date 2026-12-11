import { IconMoon } from '../../components/Icons'
import { useSettingsConfig } from './useSettingsConfig'
import { ServicoSection } from '../ServicoSection'

/** Aba Sistema: manter o PC acordado (as duas situações em que isso vale) e o modo serviço. */
export function SistemaTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, ready } = useSettingsConfig()
  // `manterAcordadoTarefas` nasceu ligado: ausente numa config antiga, vale como ligado.
  const tarefas = cfg.manterAcordadoTarefas !== false
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <section className="settings-section">
        <div className="settings-switch-text">
          <strong>
            <IconMoon size={15} /> Manter o PC acordado
          </strong>
          <span className="settings-desc">
            O computador não entra em suspensão sozinho nas situações marcadas abaixo. Fechar a tampa ou suspender pelo
            menu continua valendo.
          </span>
        </div>

        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={cfg.preventSleepWhileBusy}
            onChange={(event) => {
              const on = event.target.checked
              setCfg((c) => ({ ...c, preventSleepWhileBusy: on }))
              void patchConfig({ preventSleepWhileBusy: on })
            }}
          />
          <span>
            <strong>Enquanto o agente trabalha</strong>
            <span className="settings-desc">A tela fica acesa até ele terminar a resposta; depois, tudo volta ao normal.</span>
          </span>
        </label>

        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={tarefas}
            onChange={(event) => {
              const on = event.target.checked
              setCfg((c) => ({ ...c, manterAcordadoTarefas: on }))
              void patchConfig({ manterAcordadoTarefas: on })
            }}
          />
          <span>
            <strong>Para as tarefas agendadas</strong>
            <span className="settings-desc">
              Vale com um lembrete ou monitor ativo e o PC na tomada. Na bateria, a tarefa atrasada roda quando o PC
              acordar.
            </span>
          </span>
        </label>
      </section>
      <ServicoSection />
    </fieldset>
  )
}
