import { useState, type ReactNode, type SVGProps } from 'react'

/**
 * Modern line-icon set (stroke = currentColor), matching the Sidebar style.
 * Every icon inherits the button's color and centers via the existing flex rules.
 */
type IconProps = { size?: number } & SVGProps<SVGSVGElement>

function Svg({ size = 16, children, ...rest }: IconProps & { children: ReactNode }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  )
}

export const IconChevronLeft = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="15 6 9 12 15 18" />
  </Svg>
)
export const IconChevronRight = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="9 6 15 12 9 18" />
  </Svg>
)
export const IconCloud = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z" />
  </Svg>
)
/** Collapse the panel toward the right edge. */
export const IconCollapseRight = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="13 6 19 12 13 18" />
    <line x1="6" y1="5" x2="6" y2="19" />
  </Svg>
)
/** "Em seguida": a sugestão do próximo prompt. */
export const IconCornerDownRight = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="15 10 20 15 15 20" />
    <path d="M4 4v7a4 4 0 0 0 4 4h12" />
  </Svg>
)
export const IconArrowUp = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <line x1="12" y1="19" x2="12" y2="5" />
    <polyline points="6 11 12 5 18 11" />
  </Svg>
)
/** A cursor/pointer — "pick an element". */
export const IconPointer = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M5 4l6 16 2.2-6.2L19.5 11z" />
  </Svg>
)
export const IconGlobe = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3c2.6 2.7 3.9 5.8 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.8-3.9-9S9.4 5.7 12 3z" />
  </Svg>
)
export const IconPlus = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </Svg>
)
export const IconClose = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <line x1="6" y1="6" x2="18" y2="18" />
    <line x1="18" y1="6" x2="6" y2="18" />
  </Svg>
)
export const IconTrash = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="4 7 20 7" />
    <path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
    <path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
  </Svg>
)
export const IconAt = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3.6" />
    <path d="M15.6 12v1.4a2.4 2.4 0 0 0 4.4 1.3A9 9 0 1 0 16 19.5" />
  </Svg>
)
export const IconPaperclip = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7-7l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />
  </Svg>
)
export const IconImage = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4.5" width="18" height="15" rx="2" />
    <circle cx="8.5" cy="9.5" r="1.6" />
    <path d="M21 16l-5-5L5 19" />
  </Svg>
)
export const IconFile = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <polyline points="14 3 14 8 19 8" />
  </Svg>
)
export const IconFolder = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M3 7a2 2 0 0 1 2-2h3.5l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Svg>
)
/** Ícone do projeto "Sandbox": uma caixa de areia (balde). Barra lateral e Central. */
export const IconSandbox = ({ size = 15, ...rest }: IconProps): JSX.Element => (
  <Svg size={size} aria-hidden="true" {...rest}>
    <path d="M5 9h14l-1.5 11h-11z" />
    <path d="M8 9a4 4 0 0 1 8 0" />
  </Svg>
)
/**
 * O ícone do próprio projeto quando a pasta tem um (data URL), senão a pasta.
 * Imagem que não decodifica também cai na pasta. Barra lateral e Central.
 */
export function ProjectGlyph({ icon, size = 15 }: { icon?: string | null; size?: number }): JSX.Element {
  const [broken, setBroken] = useState(false)
  if (!icon || broken) return <IconFolder size={size} />
  return <img className="project-icon-img" src={icon} alt="" onError={() => setBroken(true)} />
}
export const IconArrowLeft = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="11 6 5 12 11 18" />
  </Svg>
)
export const IconBox = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M21 8l-9-5-9 5v8l9 5 9-5z" />
    <path d="M3 8l9 5 9-5" />
    <line x1="12" y1="13" x2="12" y2="21" />
  </Svg>
)
/** Solid square — "stop the running task". */
export const IconStop = ({ size = 14, ...rest }: IconProps): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" {...rest}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
)
export const IconSmartphone = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="7" y="2.5" width="10" height="19" rx="2.6" />
    <line x1="11" y1="18.5" x2="13" y2="18.5" />
  </Svg>
)
export const IconSettings = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Svg>
)
/** Power symbol — "stop / end the session". */
export const IconPower = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M12 3v9" />
    <path d="M6.4 6.4a8 8 0 1 0 11.2 0" />
  </Svg>
)
export const IconChevronDown = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="6 9 12 15 18 9" />
  </Svg>
)
export const IconMic = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="9" y="2.5" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
    <line x1="12" y1="17.5" x2="12" y2="21" />
    <line x1="8.5" y1="21" x2="15.5" y2="21" />
  </Svg>
)
/** Speaker with sound waves — "read this aloud". */
/** Cérebro (pensamento do agente) — duas metades com as dobras. */
export const IconBrain = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M12 5a3 3 0 0 0-5.6-1.5A3 3 0 0 0 4 7.5a3 3 0 0 0-.8 5.2A3.5 3.5 0 0 0 7 18a3 3 0 0 0 5 1.5z" />
    <path d="M12 5a3 3 0 0 1 5.6-1.5A3 3 0 0 1 20 7.5a3 3 0 0 1 .8 5.2A3.5 3.5 0 0 1 17 18a3 3 0 0 1-5 1.5z" />
    <path d="M12 5v14.5" />
    <path d="M8 9.5a2 2 0 0 1 2 2M16 9.5a2 2 0 0 0-2 2M8.5 15a2 2 0 0 0 1.5-1M15.5 15a2 2 0 0 1-1.5-1" />
  </Svg>
)

/** Grafo: três pontos ligados — a estrutura que a busca percorre (tema, degraus, decisão). */
export const IconGrafo = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="6" cy="6" r="2.2" />
    <circle cx="18" cy="8" r="2.2" />
    <circle cx="10" cy="18" r="2.2" />
    <path d="M8.1 6.4l7.7 1.2M7 8l2.2 7.9M16.6 9.8l-5.1 6.4" />
  </Svg>
)

export const IconSpeaker = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M4 9v6h3.5L13 19V5L7.5 9z" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7" />
    <path d="M19 6a8 8 0 0 1 0 12" />
  </Svg>
)
/** Filled stop square sized for the small inline message buttons. */
export const IconStopSmall = ({ size = 14, ...rest }: IconProps): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" {...rest}>
    <rect x="7" y="7" width="10" height="10" rx="1.5" />
  </svg>
)
export const IconClock = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <polyline points="12 7 12 12 15.5 14" />
  </Svg>
)

/** Warning triangle — a state that needs the user's attention, not an error. */
export const IconWarning = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M12 4.5 21 19.5H3L12 4.5z" />
    <line x1="12" y1="10" x2="12" y2="14" />
    <circle cx="12" cy="16.8" r="0.1" fill="currentColor" stroke="currentColor" strokeWidth="2.2" />
  </Svg>
)

export const IconHelp = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2-2.4 3.7" />
    <circle cx="12" cy="17" r="0.1" fill="currentColor" stroke="currentColor" strokeWidth="2.2" />
  </Svg>
)

/** Shield-check — used as the shortcut to trigger the code-review skill. */
export const IconShieldCheck = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
    <polyline points="9 12 11 14 15 10" />
  </Svg>
)

/** Expand to full screen (setas para os quatro cantos). */
export const IconExpand = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="9 4 4 4 4 9" />
    <polyline points="15 4 20 4 20 9" />
    <polyline points="15 20 20 20 20 15" />
    <polyline points="9 20 4 20 4 15" />
  </Svg>
)

/** Agents panel: a small crew of workers (the supervisor view). */
export const IconUsers = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M15.5 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" />
    <circle cx="9.2" cy="7.4" r="3.4" />
    <path d="M21 20v-1.6a3.4 3.4 0 0 0-2.6-3.3" />
    <path d="M15.6 4.2a3.4 3.4 0 0 1 0 6.5" />
  </Svg>
)

/** O quadro de tarefas: colunas dentro de uma moldura (kanban). */
export const IconBoard = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16M15 4v16" />
  </Svg>
)

/** Scrum Master: prancheta com o item conferido (a aba do Diário no painel da direita). */
export const IconScrum = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <path d="m9 14 2 2 4-4" />
  </Svg>
)

/** Escritório: prédio com janelas — a aba do Escritório 3D na barra superior. */
export const IconOffice = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="4" y="3" width="16" height="18" rx="1.5" />
    <path d="M8 7h2M14 7h2M8 11h2M14 11h2M10 21v-4h4v4" />
  </Svg>
)

/** Balão de conversa — a aba Conversa da barra superior. */
export const IconChat = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z" />
    <path d="M8 10.5h8M8 14h5" />
  </Svg>
)

/** A single agent/work unit — used on each track row. */
export const IconSparkStar = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M12 3.5l1.9 4.9 4.9 1.9-4.9 1.9L12 17.1l-1.9-4.9-4.9-1.9 4.9-1.9L12 3.5z" />
  </Svg>
)

/** Settings: general (sliders). */
export const IconSliders = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h8M16 17h4" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="8" cy="12" r="2" />
    <circle cx="14" cy="17" r="2" />
  </Svg>
)

/** Settings: models & accounts (a key). */
export const IconKey = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="8" cy="15" r="4" />
    <path d="M10.8 12.2 20 3M15 8l3 3M18 5l2 2" />
  </Svg>
)

/** Settings: storage (database cylinder). */
export const IconDatabase = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" />
    <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
  </Svg>
)

/** Settings: Windows control (monitor). */
export const IconMonitor = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </Svg>
)

/** Settings: keep the machine awake while the agent works (moon = suspensão). */
export const IconMoon = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
  </Svg>
)

/** Unlocked padlock — "allow everything". */
export const IconUnlock = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 7.5-1.9" />
  </Svg>
)

/** Show a secret. */
export const IconEye = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
)

/** Hide a secret. */
export const IconEyeOff = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M3 3l18 18" />
    <path d="M10.6 5.2A11 11 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9" />
    <path d="M6.2 6.2A16.3 16.3 0 0 0 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </Svg>
)

export const IconCheck = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <polyline points="5 12.5 10 17.5 19 7" />
  </Svg>
)
export const IconCopy = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Svg>
)
export const IconCheckCircle =(p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <polyline points="8.5 12.2 11 14.7 15.8 9.6" />
  </Svg>
)
export const IconXCircle = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
  </Svg>
)
/** Lightning — fast mode. */
export const IconZap = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M13 2.5L4.5 13.5H12l-1 8 8.5-11H12z" />
  </Svg>
)
/** Hammer — build (generate the APK). */
export const IconHammer = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M14.5 9.5L5 19a1.8 1.8 0 0 1-2.5-2.5L12 7" />
    <path d="M17.5 12.5l4-4-2-2-1 1-3.5-3.5A4.5 4.5 0 0 0 9 4l4 4-1.5 1.5 3 3 1.5-1.5z" />
  </Svg>
)

/** Tarefa agendada: relógio com setas em volta (o grupo `.arc` gira quando checando). */
export const IconTask = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="5.2" />
    <path d="M12 9.6V12l1.6 1.2" />
    <g className="arc">
      <path d="M20 12a8 8 0 0 1-13.7 5.6" />
      <path d="M4 12a8 8 0 0 1 13.7-5.6" />
      <path d="M17.9 3.6v3h-3" />
      <path d="M6.1 20.4v-3h3" />
    </g>
  </Svg>
)
export const IconBell = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </Svg>
)
export const IconAlarm = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l2 2" />
    <path d="M5 3 2 6" />
    <path d="m22 6-3-3" />
  </Svg>
)
export const IconPause = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </Svg>
)
export const IconPlay = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M7 4v16l13-8z" />
  </Svg>
)

/** Atualização do app: seta para cima dentro de um círculo. */
export const IconUpdate = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="16" x2="12" y2="8" />
    <polyline points="8.5 11.5 12 8 15.5 11.5" />
  </Svg>
)

/** Aba Preview: janela de navegador com um olho dentro. */
export const IconPreview = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 8.5h18" />
    <path d="M7 14.2c1.4-1.9 3.1-2.9 5-2.9s3.6 1 5 2.9c-1.4 1.9-3.1 2.9-5 2.9s-3.6-1-5-2.9z" />
    <circle cx="12" cy="14.2" r="1.1" />
  </Svg>
)
/** Recarregar: seta girando em volta. */
export const IconRefresh = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <polyline points="20 4 20 11 13 11" />
  </Svg>
)
/** Abrir fora do app: seta saindo da caixa. */
export const IconExternal = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
)

/** Windows-style spinning ring (apply the `.spinner` CSS class for the animation). */
export const IconSpinner = ({ size = 14, ...rest }: IconProps): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...rest}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.4" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
)

/** Suporte remoto a clientes (fone com microfone). */
export const IconHeadset = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <path d="M4.5 13.5V12a7.5 7.5 0 0 1 15 0v1.5" />
    <rect x="2.5" y="13" width="4.5" height="6.5" rx="1.6" />
    <rect x="17" y="13" width="4.5" height="6.5" rx="1.6" />
    <path d="M19.5 19.5v.3a2.2 2.2 0 0 1-2.2 2.2H13" />
  </Svg>
)
