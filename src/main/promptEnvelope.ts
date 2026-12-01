/** Provider-neutral context order. Routing and protocol adapters must never
 * choose different user instructions, documentation, memory or skill catalogs. */
export interface PromptContext {
  stamp: string
  /** Change-only catalog updates that are intentionally part of history. */
  memory: string
  /** As memórias INTEIRAS escolhidas para este turno (Haiku ou busca lexical,
   *  memorySelectionHaiku.ts), até 75.000 caracteres pelo Haiku (50.000 pela
   *  busca lexical). Vão na mensagem, e não no
   *  hook, porque o `additionalContext` do hook é cortado em 10.000 caracteres.
   *  Só o que ainda não foi injetado igual nesta conversa. Opcional: '' = nada. */
  relevantMemory?: string
  /** [SKILLADO]: as skills indicadas para este pedido e, com certeza, o SKILL.md da central
   *  (skillado/skillado.ts). Opcional: '' = nada. */
  skillado?: string
  skills: string
  /** Change-only list of projects known on this machine — same "only when it
   *  changes" rule as memory/skills, so it lands in history once, not every turn. */
  projects: string
  /** [OUTRAS_CONVERSAS]: o que os agentes das outras conversas fazem agora
   *  (crossConversation.ts). Só informativo. Opcional: '' ou ausente = nada. */
  others?: string
}

export interface RequestContext {
  docs: string
  /** Bounded relevant excerpts only; never the complete memory index. */
  memory: string
}

/**
 * The persisted user turn deliberately contains no full project-documents
 * block. It stays readable on resume and avoids copying tens of thousands of
 * tokens into every stored user message. Live request context travels through
 * Agent SDK hooks instead (composeRequestContext).
 */
export function composeUserPrompt(body: string, parts: PromptContext): string {
  const context = [parts.stamp, parts.memory, parts.relevantMemory, parts.skillado, parts.skills, parts.projects, parts.others]
    .filter(Boolean)
    .join('\n\n')
  return body ? `${context}\n\n${body}` : context
}

/** Context injected just before an actual provider request, rather than stored
 * as user text. Keep docs first: every provider sees the same authoritative
 * project view before its relevant-memory excerpts. */
export function composeRequestContext(parts: RequestContext): string {
  return [parts.docs, parts.memory].filter(Boolean).join('\n\n')
}
