/**
 * Os limites de fluxo do quadro (Configurações › Assistentes, na seção do PO — 30/11): quando um cartão parado
 * ganha o selo "parado há N dias" e quantos cartões cabem em "Fazendo" ao mesmo tempo numa conversa.
 * Matemática pura, sem IA (métricas de fluxo do Kanban).
 */
import { boardFlowConfig, type BoardFlowConfig } from '@shared/ipc'

const CAMPOS: ReadonlyArray<{ chave: keyof BoardFlowConfig; rotulo: string; desc: string }> = [
  { chave: 'fazendoDias', rotulo: 'Parado em "Fazendo"', desc: 'Dias sem mudança até o cartão ganhar o selo "parado".' },
  { chave: 'aFazerDias', rotulo: 'Parado em "A fazer"', desc: 'Dias sem mudança até o selo.' },
  { chave: 'wip', rotulo: 'Limite em "Fazendo"', desc: 'Cartões ao mesmo tempo numa conversa; acima disso, a coluna avisa.' }
]

export function FluxoQuadroSetting({ board, onChange }: { board: { flow?: BoardFlowConfig }; onChange: (flow: Partial<BoardFlowConfig>) => void }): JSX.Element {
  const flow = boardFlowConfig(board)
  return (
    <div className="settings-row settings-row-stack">
      <span>
        <strong>Fluxo do quadro</strong>
        <span className="settings-desc">Avisa quando um cartão fica parado tempo demais ou quando há trabalho demais começado ao mesmo tempo.</span>
      </span>
      <span className="fluxo-campos">
        {CAMPOS.map((c) => (
          <label key={c.chave} className="settings-field settings-field-inline" data-tip={c.desc}>
            <span className="settings-field-label">{c.rotulo}</span>
            <input
              className="settings-input"
              type="number"
              min={1}
              max={60}
              value={flow[c.chave]}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (Number.isInteger(n) && n >= 1 && n <= 60) onChange({ [c.chave]: n })
              }}
            />
          </label>
        ))}
      </span>
    </div>
  )
}
