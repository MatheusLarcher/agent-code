import { contextLimitFor, type StartAgentOptions } from '../../shared/ipc'

/**
 * Afinação da sessão do SDK que depende do TIPO de conversa — pura, testável
 * sem subir o CLI. A sessão só espalha o resultado nas `Options`.
 */

/** Quem é a sessão: comum, Agent Manager (`planning`) ou implementação de handoff (`handoff`). */
export type SessionTuningRole = Pick<StartAgentOptions, 'planning' | 'handoff'>

/**
 * Plugins desligados SÓ nas sessões do app (o terminal do usuário não muda).
 * O superpowers injeta no SessionStart o próprio processo (brainstorming → plano
 * → TDD → review) em todo pedido, por cima do pipeline do app — duas camadas com
 * o mesmo objetivo, e a do app é a verificável (ledger com evidência). Vai em
 * `Options.settings` (camada flag, acima de user/project/local) e na SUBIDA:
 * chave que governa hooks não vale em overlay posterior (sdk.d.ts, `settings`).
 */
export const APP_DISABLED_PLUGINS: Readonly<Record<string, false>> = { 'superpowers@superpowers-marketplace': false }

/** Até quantos subagentes rodam ao mesmo tempo na conversa de handoff (o TASKS_HINT pede até 6). */
export const HANDOFF_MAX_CONCURRENT_SUBAGENTS = 6

/**
 * Compactação automática de TODA conversa (pedido do usuário): modelo de 1M só
 * compacta passando de 500k; modelo menor, só no limite dele. Sem a variável, o
 * CLI usa a janela "auto" que o servidor escolhe por modelo — bem abaixo disso, e
 * a conversa compactava toda hora.
 *
 * O CLI dispara em `janela − min(saída máx., 20k)` (CLI 2.1.334, constante `o0r`),
 * por isso a janela de 1M leva a margem somada: o limiar fica nos 500k. No modelo
 * menor a janela é o próprio limite (o CLI já reduz ao máximo do modelo e guarda a
 * margem de que o resumo precisa). Env (ganha das outras fontes) — nunca o
 * percentual `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, que tem relatos de não disparar.
 */
export const LARGE_CONTEXT_MIN = 1_000_000
export const LARGE_CONTEXT_COMPACT_AT = 500_000
export const CLI_COMPACT_SUMMARY_MARGIN = 20_000

/** Janela de compactação (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`) para um limite de contexto. */
export function autoCompactWindowFor(contextLimit: number): number {
  return contextLimit >= LARGE_CONTEXT_MIN ? LARGE_CONTEXT_COMPACT_AT + CLI_COMPACT_SUMMARY_MARGIN : contextLimit
}

/** A variável da janela para o modelo da sessão. Vazio sem modelo (o CLI escolhe). */
export function autoCompactEnv(model: string | undefined): Record<string, string> {
  if (!model?.trim()) return {}
  return { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(autoCompactWindowFor(contextLimitFor(model))) }
}

function isHandoffImplementation(role: SessionTuningRole): boolean {
  return Boolean(role.handoff) && !role.planning
}

/** As variáveis que só a conversa de implementação de handoff recebe. Vazio nas outras. */
export function handoffSessionEnv(role: SessionTuningRole): Record<string, string> {
  if (!isHandoffImplementation(role)) return {}
  return { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: String(HANDOFF_MAX_CONCURRENT_SUBAGENTS) }
}
