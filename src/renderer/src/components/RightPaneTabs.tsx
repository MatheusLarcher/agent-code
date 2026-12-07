import { IconBoard, IconChat, IconCollapseRight, IconFolder, IconPreview, IconScrum, IconUsers } from './Icons'

import type { PainelId } from '../painelDireito/modelo'
import { CATALOGO_PAINEIS, PAINEL_PADRAO } from '../painelDireito/modelo'
import { PersonalizarPainel } from '../painelDireito/PersonalizarPainel'

export type RightPane = PainelId

interface Props {
  active: RightPane
  onSelect: (pane: RightPane) => void
  /** Collapses the whole right pane into the vertical rail. */
  onCollapse: () => void
  /** Os painéis escolhidos, na ordem (painelDireito/modelo.ts). Ausente: o padrão do catálogo. */
  abas?: readonly PainelId[]
  onAbas?(abas: PainelId[]): void
}

const IconMemorias = ({ size = 14 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="8" />
    <path d="M12 8v4l3 2" />
  </svg>
)
const IconSkillado = ({ size = 14 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l2.2 5.6L20 11l-5.8 2.4L12 19l-2.2-5.6L4 11l5.8-2.4z" />
  </svg>
)

const IconIntegracoes = (): JSX.Element => (
  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" />
  </svg>
)

const ICONES: Record<PainelId, JSX.Element> = {
  board: <IconBoard size={14} />,
  scrum: <IconScrum size={14} />,
  preview: <IconPreview size={14} />,
  memorias: <IconMemorias />,
  skillado: <IconSkillado />,
  arquivos: <IconFolder size={14} />,
  po: <IconChat size={14} />,
  assistentes: <IconUsers size={14} />,
  integracoes: <IconIntegracoes />
}

/** O ícone de cada painel (as abas e o trilho do painel recolhido). */
export const iconePainel = (id: PainelId): JSX.Element => ICONES[id]

/**
 * Abas do painel da direita: as que o usuário escolheu (painelDireito/). O Quadro virou aba própria no topo.
 * (o Preview mostra sites, HTML e arquivos sem sair do app — ver preview/).
 * O navegador do agente não mora mais aqui — é uma janela do Chrome no PC. O
 * A aba Scrum Master mostra o mesmo Diário do Escritório 3D.
 * Dica de cada botão: o tooltip do app (`data-tip`), nunca o `title` nativo.
 */
export function RightPaneTabs({ active, onSelect, onCollapse, abas = PAINEL_PADRAO, onAbas }: Props): JSX.Element {
  return (
    <div className="pane-tabs" role="tablist" aria-label="Painel da direita">
      {abas.map((id) => {
        const p = CATALOGO_PAINEIS.find((x) => x.id === id)
        if (!p) return null
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active === id}
            className={`pane-tab${active === id ? ' on' : ''}`}
            onClick={() => onSelect(id)}
            data-tip={p.dica}
          >
            {ICONES[id]}
            {p.nome}
          </button>
        )
      })}
      {onAbas && <PersonalizarPainel abas={abas} onMudar={onAbas} />}
      <button type="button" className="nav-btn pane-collapse" onClick={onCollapse} data-tip="Recolher painel" aria-label="Recolher painel">
        <IconCollapseRight />
      </button>
    </div>
  )
}
