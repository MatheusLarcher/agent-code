/**
 * Ferramentas cujo resultado É o segredo (o valor real do cofre): o cofre pessoal
 * (`memory_secret_get`) e o cofre do time pelo 2Dev (`cofre_time_ler`), com ou sem o
 * prefixo `mcp__<servidor>__`. Compartilhado entre a tela (que mostra só o que foi lido)
 * e a gravação da conversa no banco local, que troca o resultado por HIDDEN_SECRET. O
 * modelo recebe o valor na hora pelo SDK; só o que fica guardado é que perde o valor.
 */
export const SECRET_TOOL = /(^|__)(memory_secret_get|cofre_time_ler)$/
export const HIDDEN_SECRET = '[valor do cofre oculto]'

/** Mensagem `tool-use` de ferramenta secreta com resultado: devolve a cópia com o
 *  resultado oculto. Qualquer outro valor volta igual. */
export function hideSecretToolResult(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const msg = value as { kind?: unknown; name?: unknown; result?: unknown }
  if (msg.kind !== 'tool-use' || typeof msg.name !== 'string' || !SECRET_TOOL.test(msg.name)) return value
  if (!msg.result || typeof msg.result !== 'object') return value
  const result = msg.result as { text?: unknown }
  if (result.text === HIDDEN_SECRET) return value
  return { ...msg, result: { ...result, text: HIDDEN_SECRET } }
}
