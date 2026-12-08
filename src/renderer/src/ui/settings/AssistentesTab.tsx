import {
  BIBLIOTECARIO_MODOS,
  BIBLIOTECARIO_PADRAO,
  MEMORISTA_MODELS,
  PO_MODELS,
  boardFlowConfig,
  type BibliotecarioModo
} from '@shared/ipc'
import { FluxoQuadroSetting } from '../FluxoQuadroSetting'
import { HandoffSettingsSection } from '../HandoffSettingsSection'
import { OrganizarAgora } from '../OrganizarAgora'
import { ScrumMasterSettingsSection } from '../ScrumMasterSettingsSection'
import { IconBoard, IconDatabase } from '../../components/Icons'
import { Avancado } from './Avancado'
import { useSettingsConfig } from './useSettingsConfig'

/** O seletor de modelo de um assistente, atrás de "Avançado" (fechado, com o modelo atual ao lado). */
function ModeloAvancado({
  rotulo,
  modelos,
  valor,
  onChange
}: {
  rotulo: string
  modelos: ReadonlyArray<{ id: string; label: string }>
  valor: string
  onChange: (modelo: string) => void
}): JSX.Element {
  return (
    <Avancado resumo={modelos.find((m) => m.id === valor)?.label ?? valor}>
      <div className="settings-row">
        <span>
          <strong>{rotulo}</strong>
        </span>
        <select className="settings-input" aria-label={rotulo} value={valor} onChange={(event) => onChange(event.target.value)}>
          {modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
    </Avancado>
  )
}

/** Aba Assistentes: os ajudantes que acompanham o trabalho em paralelo. Cada um é um interruptor e uma frase. */
export function AssistentesTab(): JSX.Element {
  const { cfg, setCfg, patchConfig, ready } = useSettingsConfig()
  const bibliotecario = cfg.memorista.bibliotecario ?? BIBLIOTECARIO_PADRAO
  return (
    <fieldset className="settings-fieldset" disabled={!ready}>
      <section className={`settings-section settings-switch-section ${cfg.memorista.enabled ? 'on' : ''}`}>
        <label className="settings-switch-row">
          <span className="settings-switch-text">
            <strong>
              <IconDatabase size={15} /> Memorista
            </strong>
            <span className="settings-desc">
              Anota sozinho, na memória, o que você ensina durante a conversa. Na maioria das mensagens não guarda nada.
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={cfg.memorista.enabled}
            onChange={(event) => {
              const on = event.target.checked
              setCfg((c) => ({ ...c, memorista: { ...c.memorista, enabled: on } }))
              void patchConfig({ memorista: { enabled: on } })
            }}
          />
          <span className="switch-visual" aria-hidden="true" />
        </label>
        {cfg.memorista.enabled && (
          <div className="settings-row">
            <span>
              <strong>Bibliotecário</strong>
              <span className="settings-desc">
                De hora em hora, separa as memórias por assunto e junta as repetidas. Nunca apaga nem muda o texto de
                uma memória.
              </span>
            </span>
            <select
              className="settings-input"
              aria-label="Bibliotecário"
              value={bibliotecario}
              onChange={(event) => {
                const modo = event.target.value as BibliotecarioModo
                setCfg((c) => ({ ...c, memorista: { ...c.memorista, bibliotecario: modo } }))
                void patchConfig({ memorista: { bibliotecario: modo } })
              }}
            >
              {BIBLIOTECARIO_MODOS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {cfg.memorista.enabled && typeof window.api.bibliotecarioAgora === 'function' && (
          <OrganizarAgora desligado={bibliotecario === 'desligado'} />
        )}
        {cfg.memorista.enabled && (
          <ModeloAvancado
            rotulo="Modelo do Memorista"
            modelos={MEMORISTA_MODELS}
            valor={cfg.memorista.model}
            onChange={(model) => {
              setCfg((c) => ({ ...c, memorista: { ...c.memorista, model } }))
              void patchConfig({ memorista: { model } })
            }}
          />
        )}
      </section>

      <section className={`settings-section settings-switch-section ${cfg.board.po.enabled ? 'on' : ''}`}>
        <label className="settings-switch-row">
          <span className="settings-switch-text">
            <strong>
              <IconBoard size={15} /> PO
            </strong>
            <span className="settings-desc">
              Confere o Quadro depois de cada mensagem sua: fecha o cartão que o agente concluiu e esqueceu de marcar e
              acrescenta a tarefa que surgiu no meio. Toda correção fica anotada no cartão, com o motivo.
            </span>
          </span>
          <input
            className="switch-input"
            type="checkbox"
            checked={cfg.board.po.enabled}
            onChange={(event) => {
              const on = event.target.checked
              setCfg((c) => ({ ...c, board: { ...c.board, po: { ...c.board.po, enabled: on } } }))
              void patchConfig({ board: { po: { enabled: on } } })
            }}
          />
          <span className="switch-visual" aria-hidden="true" />
        </label>
        {cfg.board.po.enabled && (
          <FluxoQuadroSetting
            board={cfg.board}
            onChange={(parte) => {
              setCfg((c) => ({ ...c, board: { ...c.board, flow: { ...boardFlowConfig(c.board), ...parte } } }))
              void patchConfig({ board: { flow: parte } })
            }}
          />
        )}
        {cfg.board.po.enabled && (
          <ModeloAvancado
            rotulo="Modelo do PO"
            modelos={PO_MODELS}
            valor={cfg.board.po.model}
            onChange={(model) => {
              setCfg((c) => ({ ...c, board: { ...c.board, po: { ...c.board.po, model } } }))
              void patchConfig({ board: { po: { model } } })
            }}
          />
        )}
      </section>

      <ScrumMasterSettingsSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />

      <HandoffSettingsSection cfg={cfg} setCfg={setCfg} patchConfig={patchConfig} />
    </fieldset>
  )
}
