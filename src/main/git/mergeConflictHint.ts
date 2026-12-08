/**
 * O lembrete do conflito no git: quando um comando do agente (Bash/PowerShell)
 * deixa conflito (merge, pull, rebase, cherry-pick, stash pop…) ou fica com um
 * lado inteiro (--ours/--theirs, -X ours/theirs, -s ours), o resultado da
 * ferramenta volta com a regra: juntar as duas versões e só perguntar ao usuário
 * quando elas não puderem conviver.
 *
 * Por quê: em 08/12/2026 um merge ficou só com um lado e apagou um commit
 * inteiro do usuário sem ninguém perceber. Mora aqui (código, só quando
 * acontece) e não em resources/agent.md, que vai em toda mensagem.
 */

const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])
/** O que o git escreve quando sobra conflito (merge, pull, rebase, cherry-pick, stash, status). */
const CONFLICT_OUTPUT = /CONFLICT \(|Merge conflict in |Unmerged paths|both modified:|both added:|fix conflicts and then/i
/** Comando git que resolve ficando com um lado inteiro. */
const ONE_SIDE = /\bgit\b[^\n;|&]*?(?:\s--(?:ours|theirs)\b|\s-X\s*(?:ours|theirs)\b|--strategy-option[= ](?:ours|theirs)\b|\s-s\s*ours\b|--strategy[= ]ours\b)/i
const MAX_SCAN = 200_000

export const MERGE_CONFLICT_MESSAGE =
  'Conflito no git: junte as duas versões em cada trecho; não fique com um lado inteiro (--ours/--theirs ' +
  'ou apagar o bloco do outro). Só se elas não puderem conviver, pergunte ao usuário com AskUserQuestion, ' +
  'mostrando as duas, antes de gravar. No fim, confira que as mudanças dos dois lados estão no resultado e rode os testes.'

export interface MergeConflictState {
  /** O lembrete já saiu neste turno. */
  reminded: boolean
}

export function newMergeConflictState(): MergeConflictState {
  return { reminded: false }
}

function command(input: unknown): string {
  const c = (input as { command?: unknown } | null)?.command
  return typeof c === 'string' ? c : ''
}

function text(output: unknown): string {
  if (typeof output === 'string') return output.slice(0, MAX_SCAN)
  try {
    return (JSON.stringify(output) ?? '').slice(0, MAX_SCAN)
  } catch {
    return ''
  }
}

/**
 * Chamado no fim de toda ferramenta (deu certo ou falhou: merge com conflito
 * sai com código 1). Devolve o lembrete ou `null`; uma vez por turno. Muta `state`.
 */
export function mergeConflictReminder(state: MergeConflictState, toolName: string, toolInput: unknown, output: unknown): string | null {
  if (state.reminded || !SHELL_TOOLS.has(toolName)) return null
  const cmd = command(toolInput)
  if (!/\bgit\b/i.test(cmd)) return null
  if (!ONE_SIDE.test(cmd) && !CONFLICT_OUTPUT.test(text(output))) return null
  state.reminded = true
  return MERGE_CONFLICT_MESSAGE
}

/** Turno novo: o lembrete pode sair de novo. */
export function noteMergeConflictTurn(state: MergeConflictState): void {
  state.reminded = false
}
