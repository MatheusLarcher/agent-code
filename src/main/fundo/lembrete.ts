/**
 * Lembrete que o app cola na resposta de uma ferramenta quando o agente deixa
 * algo rodando depois da chamada: sem registro, isso some calado se o app cair.
 */
export const LEMBRETE_FUNDO =
  'Você deixou trabalho rodando em segundo plano. Se o app reiniciar ele some sem aviso: registre com mcp__fundo__fundo_registrar (pid, log, marca de fim e como retomar sem refazer o feito). ' +
  'Se já registrou, ignore; ao relançar, chame de novo com o mesmo id e o pid novo.'

const DESTACADO = /Start-Process|\bnohup\b|\bsetsid\b|\bdisown\b|start \/b/i

function campo(input: unknown, nome: string): unknown {
  return input && typeof input === 'object' ? (input as Record<string, unknown>)[nome] : undefined
}

export function lembreteFundo(toolName: string, input: unknown): string | null {
  if (toolName === 'Monitor') return LEMBRETE_FUNDO
  const fundo = campo(input, 'run_in_background') === true
  if (toolName === 'Bash' || toolName === 'PowerShell') {
    if (fundo) return LEMBRETE_FUNDO
    const cmd = campo(input, 'command')
    if (typeof cmd === 'string' && DESTACADO.test(cmd)) return LEMBRETE_FUNDO
    return null
  }
  if ((toolName === 'Agent' || toolName === 'Task') && fundo) return LEMBRETE_FUNDO
  return null
}
