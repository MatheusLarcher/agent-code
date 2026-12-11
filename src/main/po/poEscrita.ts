/**
 * O turno escreveu algo? Só então o PO roda (docs/superpowers/specs/2026-12-07-po-cartao-por-pedido-design.md).
 * Conta uma ferramenta de escrita OU o `git status --porcelain` do projeto ter mudado durante o turno
 * (cobre o que o Bash escreveu).
 */
import { execFile } from 'node:child_process'
import { boardItemStatus } from '../../shared/ipc'
import type { BoardService } from '../board/boardService'

export const FERRAMENTAS_DE_ESCRITA = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const

export function turnoEscreveu(ferramentas: readonly string[], gitAntes: string | null, gitDepois: string | null): boolean {
  if (ferramentas.some((f) => (FERRAMENTAS_DE_ESCRITA as readonly string[]).includes(f))) return true
  return gitAntes !== null && gitDepois !== null && gitAntes !== gitDepois
}

/** A conversa tem cartão próprio "a fazer" ou "fazendo" (nem concluído, nem dispensado)? Quadro fora do ar = não. Nunca lança. */
export async function temCartaoAberto(board: Pick<BoardService, 'list'>, cwd: string, convId: string): Promise<boolean> {
  const cards = await board.list(cwd, { conversationId: convId }).catch(() => null)
  return (cards ?? []).some((c) => c.conversationId === convId && !c.dismissedAt &&boardItemStatus(c) !== 'completed')
}

/** `git status --porcelain` da pasta, ou `null` sem repositório ou com falha. Nunca lança. */
export function gitStatusPorcelain(cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', ['status', '--porcelain'], { cwd, timeout: 5_000, windowsHide: true }, (error, stdout) =>
      resolve(error ? null : String(stdout))
    )
  })
}
