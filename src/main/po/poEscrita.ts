/**
 * O turno escreveu algo? Só então o PO roda (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md).
 * Conta uma ferramenta de escrita OU o `git status --porcelain` do projeto ter mudado durante o turno
 * (cobre o que o Bash escreveu).
 */
import { execFile } from 'node:child_process'

export const FERRAMENTAS_DE_ESCRITA = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const

export function turnoEscreveu(ferramentas: readonly string[], gitAntes: string | null, gitDepois: string | null): boolean {
  if (ferramentas.some((f) => (FERRAMENTAS_DE_ESCRITA as readonly string[]).includes(f))) return true
  return gitAntes !== null && gitDepois !== null && gitAntes !== gitDepois
}

/** `git status --porcelain` da pasta, ou `null` sem repositório ou com falha. Nunca lança. */
export function gitStatusPorcelain(cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['status', '--porcelain'], { cwd, timeout: 5_000, windowsHide: true }, (error, stdout) =>
      resolve(error ? null : String(stdout))
    )
  })
}
