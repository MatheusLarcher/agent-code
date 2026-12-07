import type { JSX, ReactNode } from 'react'

/**
 * A linha de ferramentas do Quadro (mockup docs/mockups/quadro-cabecalho.html, Proposta A):
 * o que ver (Esta conversa | Projeto), como ver (colunas | lista, em ícones), o
 * progresso (anel) e as ações (Mapa em ícone, "Fala, PO" em destaque). O recolher
 * fica só na linha das abas (RightPaneTabs). Dicas pelo tooltip do app (`data-tip`).
 */
interface Props {
  mode: 'board' | 'list'
  onMode: (mode: 'board' | 'list') => void
  wholeProject: boolean
  onWholeProject: (whole: boolean) => void
  done: number
  total: number
  onOpenMap?: () => void
  onOpenPoChat?: () => void
  /** O sino do quadro (SinoDoQuadro), antes do anel de progresso. */
  sino?: ReactNode
}

const Svg = ({ children }: { children: ReactNode }): JSX.Element => (
  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const IconColumns = (): JSX.Element => (
  <Svg>
    <rect x="3" y="4" width="5" height="16" rx="1" />
    <rect x="10" y="4" width="5" height="10" rx="1" />
    <rect x="17" y="4" width="4" height="13" rx="1" />
  </Svg>
)
const IconList = (): JSX.Element => (
  <Svg>
    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
  </Svg>
)
const IconMap = (): JSX.Element => (
  <Svg>
    <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" />
  </Svg>
)

const RING = 2 * Math.PI * 7.5

export function BoardBar({ mode, onMode, wholeProject, onWholeProject, done, total, onOpenMap, onOpenPoChat, sino }: Props): JSX.Element {
  const pct = total > 0 ? done / total : 0
  const tip = total === 1 ? `${done} de 1 tarefa feita` : `${done} de ${total} tarefas feitas`
  return (
    <header className="board-bar">
      <span className="board-seg" role="group" aria-label="O que mostrar">
        <button type="button" className={wholeProject ? '' : 'on'} onClick={() => onWholeProject(false)} data-tip="Só as tarefas deste chat">
          Esta conversa
        </button>
        <button type="button" className={wholeProject ? 'on' : ''} onClick={() => onWholeProject(true)} data-tip="As tarefas de todas as conversas do projeto">
          Projeto
        </button>
      </span>
      <span className="board-seg icons" role="group" aria-label="Exibição">
        <button type="button" className={mode === 'board' ? 'on' : ''} onClick={() => onMode('board')} data-tip="Colunas" aria-label="Quadro">
          <IconColumns />
          <span className="sr-only">Quadro</span>
        </button>
        <button type="button" className={mode === 'list' ? 'on' : ''} onClick={() => onMode('list')} data-tip="Lista" aria-label="Lista">
          <IconList />
          <span className="sr-only">Lista</span>
        </button>
      </span>
      <span className="board-bar-spacer" />
      {sino}
      <span className="board-count" data-tip={tip}>
        <svg className="board-ring" viewBox="0 0 20 20" aria-hidden="true">
          <circle className="bg" cx="10" cy="10" r="7.5" />
          <circle className="fg" cx="10" cy="10" r="7.5" strokeDasharray={RING} strokeDashoffset={RING * (1 - pct)} />
        </svg>
        {done}/{total}
      </span>
      {(onOpenMap || onOpenPoChat) && <span className="board-bar-sep" aria-hidden="true" />}
      {onOpenMap && (
        <button type="button" className="board-icon-btn" onClick={onOpenMap} data-tip="Mapa do projeto: os arquivos mais tocados nesta conversa" aria-label="Mapa">
          <IconMap />
          <span className="sr-only">Mapa</span>
        </button>
      )}
      {/* O chat com o PO sobre as tarefas (poChat/), no lugar do chat principal. */}
      {onOpenPoChat && (
        <button type="button" className="board-po-btn po-chat-open" onClick={onOpenPoChat} data-tip="Conversar com o PO sobre as tarefas do projeto">
          <span className="board-po-orb" aria-hidden="true" />
          Fala, PO
        </button>
      )}
    </header>
  )
}

/** O quadro vazio: as três colunas esboçadas e um texto curto. */
export function BoardEmpty(): JSX.Element {
  const cols: { label: string; tone: string; ghosts: number }[] = [
    { label: 'A fazer', tone: 'todo', ghosts: 2 },
    { label: 'Fazendo', tone: 'doing', ghosts: 1 },
    { label: 'Feito', tone: 'done', ghosts: 0 }
  ]
  return (
    <div className="board-empty-ghost">
      <div className="board-ghost-cols" aria-hidden="true">
        {cols.map((c) => (
          <div className="board-ghost-col" key={c.label}>
            <h4>
              <span className={`dot ${c.tone}`} />
              {c.label}
              <em>0</em>
            </h4>
            {Array.from({ length: c.ghosts }, (_, i) => (
              <div className={`board-ghost-card${i === 1 || c.ghosts === 1 ? ' short' : ''}`} key={i} />
            ))}
          </div>
        ))}
      </div>
      <p className="board-empty-msg">
        <strong>Nenhuma tarefa ainda</strong>
        <span>Os passos do plano do agente aparecem aqui e se marcam sozinhos.</span>
      </p>
    </div>
  )
}
