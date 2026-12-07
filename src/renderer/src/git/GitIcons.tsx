/** Ícones de traço do git (mockup aprovado, tela A). Forma diferente para cada sinal; a cor só reforça. */

const sv = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export const IconGitDot = ({ size = 12 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="4" fill="currentColor" />
  </svg>
)

export const IconGitUp = ({ size = 12 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
  </svg>
)

export const IconGitDown = ({ size = 12 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="M8 3v10M3.5 8.5 8 13l4.5-4.5" />
  </svg>
)

/** Sincronizar com o GitHub: duas setas em círculo (baixa e envia). */
export const IconGitSync = ({ size = 13 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="M13 6.5A5 5 0 0 0 4 4.2L2.8 5.5M3 9.5a5 5 0 0 0 9 2.3l1.2-1.3" />
    <path d="M2.8 2.5v3h3M13.2 13.5v-3h-3" />
  </svg>
)

export const IconGitLock = ({ size = 15 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
  </svg>
)

export const IconGitAlert = ({ size = 16 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="M8 2.5 14 13H2zM8 6.5v3M8 11.3v.2" />
  </svg>
)

export const IconGitX = ({ size = 16 }: { size?: number }): JSX.Element => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </svg>
)

export const IconGitSpin = ({ size = 16 }: { size?: number }): JSX.Element => (
  <svg className="git-spin" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" {...sv}>
    <path d="M8 2.5A5.5 5.5 0 1 1 2.5 8" />
  </svg>
)

export function IconGitBranch(): JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="4" cy="3.5" r="1.8" />
      <circle cx="4" cy="12.5" r="1.8" />
      <circle cx="12" cy="6" r="1.8" />
      <path d="M4 5.3v5.4M12 7.8c0 2.4-3.6 2.4-7 3.4" />
    </svg>
  )
}
