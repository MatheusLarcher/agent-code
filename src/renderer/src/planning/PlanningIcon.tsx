/** Glifo do Planejamento (um roteiro: ponto de partida → curva → chegada).
 *  Mesmo traço dos ícones da barra lateral (stroke = currentColor). */
export function IconPlanning({ size = 14 }: { size?: number }): JSX.Element {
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
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="18" cy="5" r="2.5" />
      <path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5" />
    </svg>
  )
}

/** Planejamento feito em outro PC: a nuvem com os dois pontos ligados do roteiro dentro. */
export function IconPlanningCloud({ size = 14 }: { size?: number }): JSX.Element {
  return (
    <svg
      className="ico-nuvem"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M17.5 20h-9a7 7 0 1 1 6.7-9h2.3a4.5 4.5 0 1 1 0 9z" />
      <circle cx="7.6" cy="15.6" r="1.1" fill="currentColor" />
      <circle cx="16.4" cy="15.6" r="1.1" fill="currentColor" />
      <path d="M8 15.6h8" strokeWidth={1.4} />
    </svg>
  )
}
