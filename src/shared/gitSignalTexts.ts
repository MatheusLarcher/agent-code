/**
 * Os sinais do git (●N ↑N ↓N) fora da tela do PC: o celular lê os números pela ponte
 * (`/api/git-signals`) e mostra os mesmos textos do PC, sem a parte de clicar
 * (singular/plural como em renderer/src/git/gitTexts.ts).
 */

/** O que o PC já sabe do projeto: alterados sem salvar, salvos sem enviar, para baixar. */
export interface GitSignalCounts {
  changed: number
  ahead: number
  behind: number
}

/** Resposta de `/api/git-signals`: null = nada a mostrar (sem leitura no PC, não é repositório, Sandbox). */
export interface GitSignalsResponse {
  signals: GitSignalCounts | null
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios)

/** Sem o número na frente: a folha do celular mostra o número na coluna do ícone. */
export const dirtyLabel = (n: number): string =>
  `${plural(n, 'arquivo alterado ainda não salvo', 'arquivos alterados ainda não salvos')} (sem commit)`
export const aheadLabel = (n: number): string =>
  `${plural(n, 'salvamento ainda não enviado', 'salvamentos ainda não enviados')} (push pendente)`
export const behindLabel = (n: number): string =>
  `${plural(n, 'atualização no GitHub para baixar', 'atualizações no GitHub para baixar')} (pull)`

export const dirtyText = (n: number): string => `${n} ${dirtyLabel(n)}.`
export const aheadText = (n: number): string => `${n} ${aheadLabel(n)}.`
export const behindText = (n: number): string => `${n} ${behindLabel(n)}.`
