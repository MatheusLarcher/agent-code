/**
 * Textos do git na tela: palavra simples com o termo técnico entre parênteses
 * (card decisao-textos-termo-entre-parenteses). O mesmo nome do começo ao fim.
 */

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios)

export const tipDirty = (n: number): string =>
  `${n} ${plural(n, 'arquivo alterado ainda não salvo', 'arquivos alterados ainda não salvos')} (sem commit). Clique para salvar.`

export const tipAhead = (n: number): string =>
  `${n} ${plural(n, 'salvamento ainda não enviado', 'salvamentos ainda não enviados')} (push pendente).`

/** ↓N: clicar baixa; com o agente trabalhando, espera. */
export const tipBehind = (n: number, busy: boolean): string =>
  `${n} ${plural(n, 'atualização no GitHub para baixar', 'atualizações no GitHub para baixar')} (pull). ` +
  (busy ? 'Espere o agente terminar para baixar.' : 'Clique para baixar.')

export const PULL_LABEL = 'Baixar'
export const PULL_TERM = '(pull)'
export const SAVE_LABEL = 'Salvar'
export const SAVE_TERM = '(commit)'

export const TIP_PULL = 'Baixar as atualizações do GitHub (pull)'
export const TIP_PULL_BUSY = 'Espere o agente terminar para baixar (pull).'
export const TIP_PULL_NO_ORIGIN = 'Este projeto ainda não tem um endereço no GitHub para baixar (pull).'
export const TIP_PULL_CONNECT = 'Conecte sua conta do GitHub para baixar (pull).'
export const tipPush = (n: number): string => `Enviar ${n} ${plural(n, 'salvamento', 'salvamentos')} para o GitHub (push).`
export const TIP_SAVE = 'Ver o que mudou e salvar (commit)'
export const TIP_NOTHING_TO_SAVE = 'Nada para salvar: nenhum arquivo alterado.'
export const TIP_MISSING_GIT = 'O git não está instalado nesta máquina. Clique para instalar.'
