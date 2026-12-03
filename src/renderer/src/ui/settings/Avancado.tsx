import { useId, useState, type ReactNode } from 'react'
import { IconChevronDown } from '../../components/Icons'

interface Props {
  /** Texto do botão. */
  titulo?: string
  /** Valor atual, mostrado ao lado do título mesmo com o bloco fechado (ex.: o modelo escolhido). */
  resumo?: string
  /** Começa aberto. Padrão: fechado. */
  abertoDeInicio?: boolean
  children: ReactNode
}

/**
 * Bloco recolhível das Configurações: o que quase ninguém precisa mexer fica atrás
 * de um botão "Avançado", fechado por padrão. É um `<button>` de verdade — Tab
 * chega nele, Enter e Espaço abrem — e o conteúdo fechado não fica na tela.
 */
export function Avancado({ titulo = 'Avançado', resumo, abertoDeInicio = false, children }: Props): JSX.Element {
  const [aberto, setAberto] = useState(abertoDeInicio)
  const id = useId()
  return (
    <div className="settings-avancado">
      <button
        type="button"
        className="settings-avancado-toggle"
        aria-expanded={aberto}
        aria-controls={aberto ? id : undefined}
        onClick={() => setAberto((v) => !v)}
      >
        <IconChevronDown size={14} className={`settings-chevron ${aberto ? 'open' : ''}`} />
        <span>{titulo}</span>
        {resumo && <span className="settings-hint">{resumo}</span>}
      </button>
      {aberto && (
        <div id={id} className="settings-avancado-corpo">
          {children}
        </div>
      )}
    </div>
  )
}
