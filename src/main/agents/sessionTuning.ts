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
const APP_DISABLED_PLUGINS: Readonly<Record<string, false>> = { 'superpowers@superpowers-marketplace': false }

/** O Ponytail é do usuário: ligado por padrão, desligado só se ele pediu nas Configurações (`ponytailLigado`). */
export function pluginsDesligados(ponytailLigado: boolean | undefined): Record<string, false> {
  return ponytailLigado === false ? { ...APP_DISABLED_PLUGINS, 'ponytail@ponytail': false } : { ...APP_DISABLED_PLUGINS }
}

/** Até quantos subagentes rodam ao mesmo tempo na conversa de handoff (o TASKS_HINT pede até 6). */
export const HANDOFF_MAX_CONCURRENT_SUBAGENTS = 6

/**
 * Compactação automática de TODA conversa: modelo de 1M compacta passando de 200k
 * (antes 500k; ver docs/REDUCAO-CONSUMO-INJECOES.md §12 — a conversa relê o histórico
 * inteiro a cada pedido, então o histórico menor é o que mais poupa); modelo menor,
 * só no limite dele. Sem a variável, o CLI usa a janela "auto" que o servidor escolhe
 * por modelo — bem abaixo disso, e a conversa compactava toda hora.
 *
 * O CLI dispara em `janela − min(saída máx., 20k)` (CLI 2.1.334, constante `o0r`),
 * por isso a janela de 1M leva a margem somada. No modelo menor a janela é o próprio
 * limite (o CLI já reduz ao máximo do modelo e guarda a margem de que o resumo
 * precisa). Env (ganha das outras fontes) — nunca o percentual
 * `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, que tem relatos de não disparar.
 *
 * Ajuste do usuário: a variável de ambiente `AGENTCODE_COMPACTAR_EM` (tokens, de 100k a
 * 500k). Valor ilegível ou fora da faixa cai no padrão — nunca desliga a compactação.
 */
export const LARGE_CONTEXT_MIN = 1_000_000
export const LARGE_CONTEXT_COMPACT_AT_PADRAO = 200_000
const COMPACT_AT_MIN = 100_000
const COMPACT_AT_MAX = 500_000
export const CLI_COMPACT_SUMMARY_MARGIN = 20_000
/**
 * Folga entre o limiar do app e o do CLI. O CLI compacta ANTES de responder (o
 * usuário manda a mensagem e espera o resumo); o app compacta no limiar com a
 * conversa parada (idleCompaction.ts), e o CLI fica só de rede de proteção, esta
 * folga acima — o que um turno comum soma sem chegar nele. Vale para o handoff
 * (a etapa segura a automática, stageCompaction.ts) e para o modelo menor.
 */
export const COMPACT_HEADROOM = 40_000
/**
 * Folga da conversa comum de 1M, que o app compacta parada (idleCompaction.ts).
 * O CLI dispara em `janela − 20k − 13k` (buffer próprio dele: medido em 227k com
 * janela de 260k), então a folga de 40k sobrava 27k — um turno com ferramentas
 * passava disso e a conversa compactava no meio do uso. Com 200k o CLI só entra a
 * ~387k, se o usuário nunca parar.
 */
export const IDLE_COMPACT_HEADROOM = 200_000

/** O limiar de compactação escolhido (número ou texto); fora da faixa, o padrão. */
export function compactarEm(valor: unknown): number {
  const n = typeof valor === 'string' && valor.trim() ? Number(valor) : valor
  return typeof n === 'number' && Number.isInteger(n) && n >= COMPACT_AT_MIN && n <= COMPACT_AT_MAX
    ? n
    : LARGE_CONTEXT_COMPACT_AT_PADRAO
}

/** Janela de compactação (`CLAUDE_CODE_AUTO_COMPACT_WINDOW`) para um limite de contexto. */
export function autoCompactWindowFor(contextLimit: number, compactAt = LARGE_CONTEXT_COMPACT_AT_PADRAO, headroom = COMPACT_HEADROOM): number {
  return contextLimit >= LARGE_CONTEXT_MIN ? compactAt + headroom + CLI_COMPACT_SUMMARY_MARGIN : contextLimit
}

/** A partir de quantos tokens o app compacta a conversa parada: a folga abaixo de onde o CLI dispara. */
export function idleCompactAt(contextLimit: number, compactAt = LARGE_CONTEXT_COMPACT_AT_PADRAO): number {
  return autoCompactWindowFor(contextLimit, compactAt) - CLI_COMPACT_SUMMARY_MARGIN - COMPACT_HEADROOM
}

/**
 * A variável da janela para o modelo da sessão. Vazio sem modelo (o CLI escolhe).
 * `compactaParada`: a conversa que o app compacta parada (não é handoff) ganha a folga larga.
 */
export function autoCompactEnv(model: string | undefined, compactAt?: number, compactaParada = false): Record<string, string> {
  if (!model?.trim()) return {}
  const headroom = compactaParada ? IDLE_COMPACT_HEADROOM : COMPACT_HEADROOM
  return { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(autoCompactWindowFor(contextLimitFor(model), compactAt, headroom)) }
}

/**
 * Experimento: busca de ferramentas sob demanda (`ENABLE_TOOL_SEARCH=true` do CLI) para
 * encolher o prefixo de cada conversa nova. Desligado por padrão — o CLI já usa o modo
 * automático dele, e forçar pode somar pedidos por mensagem (o `ToolSearch` é um pedido
 * a mais). Liga com `AGENTCODE_TOOL_SEARCH=1`, só na rota Anthropic; compare antes e
 * depois com `scripts/cache-monitor.py --resumo` (docs/REDUCAO-CONSUMO-INJECOES.md §12).
 */
export function toolSearchEnv(pedido: unknown, transporte: 'anthropic' | 'outro'): Record<string, string> {
  return pedido === '1' && transporte === 'anthropic' ? { ENABLE_TOOL_SEARCH: 'true' } : {}
}

function isHandoffImplementation(role: SessionTuningRole): boolean {
  return Boolean(role.handoff) && !role.planning
}

/** As variáveis que só a conversa de implementação de handoff recebe. Vazio nas outras. */
export function handoffSessionEnv(role: SessionTuningRole): Record<string, string> {
  if (!isHandoffImplementation(role)) return {}
  return { CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: String(HANDOFF_MAX_CONCURRENT_SUBAGENTS) }
}
