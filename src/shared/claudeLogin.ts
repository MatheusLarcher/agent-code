/** Login do Claude em andamento, como a tela vê (sem nenhum segredo). */
export interface ClaudeLoginState {
  /** Há um login do Claude esperando o navegador (ou o código colado). */
  active: boolean
  /** Link para entrar quando o navegador não abriu sozinho (termina na página do código). */
  url?: string
  /** O último código colado foi recusado pelo Claude (o login terminou). */
  codeRejected?: boolean
}
export type ClaudeLoginCodeResult = { ok: true } | { ok: false; reason: 'no-login' | 'invalid' }
