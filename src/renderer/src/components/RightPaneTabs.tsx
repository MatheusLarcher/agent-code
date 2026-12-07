import type { TaskCounts } from '@shared/stepProgress'
import { IconBoard, IconCollapseRight, IconPreview, IconScrum } from './Icons'

import type { PainelId } from '../painelDireito/modelo'
import { CATALOGO_PAINEIS } from '../painelDireito/modelo'
import { PersonalizarPainel } from '../painelDireito/PersonalizarPainel'

export type RightPane = PainelId

interface Props {
  active: RightPane
  onSelect: (pane: RightPane) => void
  /** Collapses the whole right pane into the vertical rail. */
  onCollapse: () => void
  /** Subagents running right now — acende a aba Quadro, que é onde o elenco
   *  inteiro (executor por cartão, po/vigia/crítico/memória por coluna) vive. */
  liveAgents: number
  /** Progresso do quadro (concluídas/total, a contagem única taskCounts) e quantos cartões esperam você — `null` quando não há tarefa. */
  boardProgress: (Pick<TaskCounts, 'done' | 'total'> & { awaiting?: number }) | null
  /** Os painéis escolhidos, na ordem (painelDireito/modelo.ts). Ausente: Quadro, Scrum e Preview, como antes. */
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

/**
 * Segmented switch at the top of the right-hand pane: Quadro ⇄ Scrum Master ⇄ Preview
 * (o Preview mostra sites, HTML e arquivos sem sair do app — ver preview/).
 * O navegador do agente não mora mais aqui — é uma janela do Chrome no PC. O
 * Quadro é o padrão; a aba Scrum Master mostra o mesmo Diário do Escritório 3D.
 * Dica de cada botão: o tooltip do app (`data-tip`), nunca o `title` nativo.
 */
export function RightPaneTabs({ active, onSelect, onCollapse, liveAgents, boardProgress, abas = ['board', 'scrum', 'preview'], onAbas }: Props): JSX.Element {
  const awaitingTip = boardProgress?.awaiting === 1 ? '1 cartão espera você' : `${boardProgress?.awaiting ?? 0} cartões esperam você`
  const icone = (id: PainelId): JSX.Element =>
    id === 'board' ? <IconBoard size={14} /> : id === 'scrum' ? <IconScrum size={14} /> : id === 'preview' ? <IconPreview size={14} /> : id === 'memorias' ? <IconMemorias /> : <IconSkillado />
  return (
    <div className="pane-tabs" role="tablist" aria-label="Painel da direita">
      {abas.map((id) => {
        const p = CATALOGO_PAINEIS.find((x) => x.id === id)!
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active === id}
            className={`pane-tab${active === id ? ' on' : ''}${id === 'board' && liveAgents > 0 ? ' live' : ''}`}
            onClick={() => onSelect(id)}
            data-tip={p.dica}
          >
            {icone(id)}
            {p.nome}
            {id === 'board' && boardProgress && boardProgress.total > 0 && (
              <span className="pane-tab-count">{`${boardProgress.done}/${boardProgress.total}`}</span>
            )}
            {id === 'board' && !!boardProgress?.awaiting && (
              <span className="pane-tab-count awaiting" data-tip={awaitingTip}>
                {boardProgress.awaiting}
              </span>
            )}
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
