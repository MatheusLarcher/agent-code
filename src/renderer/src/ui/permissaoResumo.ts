import type { PermissionRequest } from '@shared/ipc'

/**
 * Cartão de permissão com resumo pronto do main para as ferramentas do 2Dev (`mcp__2dev__*`:
 * pedidos e cofre do time). O main manda em `input` o que mostrar: `Ação` vira o título, as
 * demais chaves viram linhas e `__confirmacao` diz se o botão é normal (`confirmar`) ou
 * "segure para confirmar" (`segurar`). Chaves que começam com `__` são controle e nunca
 * aparecem na tela.
 */
export interface ResumoPermissao {
  acao: string
  campos: [string, string][]
  segurar: boolean
}

const PREFIXO_2DEV = 'mcp__2dev__'

/** O main manda texto; o que vier diferente aparece legível, nunca "[object Object]". */
function texto(v: unknown): string {
  if (typeof v === 'string') return v
  if (v === null || v === undefined) return ''
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

export function resumoPermissao(request: PermissionRequest): ResumoPermissao | null {
  if (!request.toolName.startsWith(PREFIXO_2DEV)) return null
  if (!request.input || typeof request.input !== 'object' || Array.isArray(request.input)) return null
  const o = request.input as Record<string, unknown>
  const titulo = typeof o['Ação'] === 'string' ? o['Ação'].trim() : ''
  const acao = titulo || 'Confirmar ação no 2Dev'
  const campos = Object.entries(o)
    .filter(([k]) => k !== 'Ação' && !k.startsWith('__'))
    .map(([k, v]): [string, string] => [k, texto(v)])
  return { acao, campos, segurar: o.__confirmacao === 'segurar' }
}
