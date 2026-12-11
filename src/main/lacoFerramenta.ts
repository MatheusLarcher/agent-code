import { createHash } from 'node:crypto'

/**
 * Detector de laço: a mesma ferramenta com a mesma entrada muitas vezes seguidas,
 * no mesmo agente (o principal ou cada subagente, pelo `agent_id`). Um subagente
 * em laço continua emitindo mensagens, então o vigia de silêncio (stallWatch)
 * nunca o vê parado; o aviso vai colado no resultado da ferramenta (mesmo gancho
 * do lembrete do fundo) para o próprio agente sair do laço. Nunca para nada.
 */
export const LACO_REPETICOES = 8
const MAX_AGENTES = 200

/** JSON com as chaves em ordem: a mesma entrada dá sempre o mesmo texto. */
function estavel(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'undefined'
  if (Array.isArray(v)) return `[${v.map(estavel).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${estavel(o[k])}`).join(',')}}`
}

export function chaveChamada(toolName: string, input: unknown): string {
  let corpo: string
  try {
    corpo = estavel(input)
  } catch {
    corpo = String(input)
  }
  return `${toolName}\n${createHash('sha1').update(corpo).digest('hex')}`
}

export function textoLaco(toolName: string, vezes: number): string {
  return (
    `Laço: você chamou ${toolName} ${vezes} vezes seguidas com exatamente a mesma entrada. ` +
    'Repetir não muda o resultado. Pare de repetir: mude a abordagem, confira se o que espera já aconteceu ' +
    'ou explique ao usuário o que está travando.'
  )
}

export class LacoFerramenta {
  private readonly ultimo = new Map<string, { chave: string; vezes: number }>()

  /** Uma chamada que terminou. Devolve o aviso a partir da 8ª repetição seguida, senão null. */
  notar(agentId: string | null | undefined, toolName: string, input: unknown): string | null {
    const agente = agentId || ''
    const chave = chaveChamada(toolName, input)
    const antes = this.ultimo.get(agente)
    const vezes = antes?.chave === chave ? antes.vezes + 1 : 1
    this.ultimo.delete(agente)
    if (this.ultimo.size >= MAX_AGENTES) this.ultimo.delete(this.ultimo.keys().next().value as string)
    this.ultimo.set(agente, { chave, vezes })
    return vezes >= LACO_REPETICOES ? textoLaco(toolName, vezes) : null
  }
}
