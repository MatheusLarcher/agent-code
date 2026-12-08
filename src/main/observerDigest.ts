/**
 * O resumo de uma chamada de ferramenta que os observadores (PO, memorista)
 * põem no digest. Compartilhado de propósito: os digests têm a mesma forma e o
 * mesmo teto por ação.
 */

/** Teto do detalhe de uma ação no digest. */
export const OBSERVER_MAX_CALL_CHARS = 200

/** Reduz uma chamada de ferramenta ao detalhe curto que o digest carrega.
 *  Nunca devolve conteúdo de arquivo — só o alvo/parâmetro da ação. */
export function summarizeCall(tool: string, input: unknown): string {
  const obj = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const pick = (...keys: string[]): string => {
    for (const key of keys) {
      const value = obj[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
    }
    return ''
  }
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return clip(pick('command'), OBSERVER_MAX_CALL_CHARS)
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return pick('file_path', 'notebook_path', 'path')
    case 'Grep':
    case 'Glob':
      return pick('pattern', 'query')
    case 'Skill':
      return pick('skill')
    case 'Agent':
    case 'Task':
      return pick('description', 'subagent_type')
    case 'WebSearch':
    case 'WebFetch':
      return pick('query', 'url')
    case 'AskUserQuestion':
      return pick('question')
    default:
      return clip(pick('file_path', 'path', 'query', 'description'), OBSERVER_MAX_CALL_CHARS)
  }
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}
