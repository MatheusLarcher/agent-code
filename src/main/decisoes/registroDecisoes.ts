/**
 * Registro de decisões: toda escolha automática do app (memória, skill, criação de memória, ação do
 * bibliotecário) vira uma linha, e o que aconteceu depois (resultado do turno, reação do usuário, memória
 * aberta, skill usada) vira outra, ligada pelo mesmo `turnoId`. É a base para medir e retreinar os modelos
 * (docs/REGISTRO-DECISOES.md).
 *
 * - Um arquivo JSONL por dia em `<pasta local>/decisoes/AAAA-MM-DD.jsonl` (DuckDB lê direto:
 *   `read_json_auto('decisoes/*.jsonl')`). Fica só neste PC; arquivos com mais de 180 dias são apagados.
 * - Esquema versionado (`v`); cada evento leva a versão do app e, quando houver, a do modelo que decidiu.
 * - Nunca lança: registrar é só para medir.
 */
import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const ESQUEMA_DECISOES = 1
const DIAS_GUARDADOS = 180

export type TipoEvento =
  | 'memoria.escolha'
  | 'skill.escolha'
  | 'memoria.criacao'
  | 'bibliotecario.acao'
  | 'turno.resultado'
  | 'rotulo.reacao'
  | 'rotulo.memoria-aberta'
  | 'rotulo.memoria-lida'
  | 'rotulo.skill-usada'
  | 'rotulo.skill-ligada'
  | 'po.chamada'

export interface EventoDecisao {
  tipo: TipoEvento
  convId?: string
  /** A mensagem do usuário que originou a decisão (liga decisão → resultado → rótulos). */
  turnoId?: string
  /** Versão do modelo/regra que decidiu (ex.: `modeloEscolha 2026-11-29-81p`). */
  modelo?: string
  dados: Record<string, unknown>
}

let pasta: string | null = null
let versaoApp = ''
let limpou = false

/** Chamado uma vez na abertura (index.ts). Sem isto, nada é gravado (testes, scripts). */
export function configurarRegistroDecisoes(dir: string, appVersion: string): void {
  pasta = dir
  versaoApp = appVersion
}

function limparAntigos(dir: string, agora: number): void {
  if (limpou) return
  limpou = true
  try {
    const corte = new Date(agora - DIAS_GUARDADOS * 86_400_000).toISOString().slice(0, 10)
    for (const n of readdirSync(dir)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n) && n.slice(0, 10) < corte) rmSync(join(dir, n), { force: true })
  } catch {
    // limpeza é opcional
  }
}

/** Grava um evento; devolve o id dele ('' quando o registro está desligado ou falhou). */
export function registrarDecisao(e: EventoDecisao, agora = Date.now()): string {
  if (!pasta) return ''
  try {
    mkdirSync(pasta, { recursive: true })
    limparAntigos(pasta, agora)
    const id = randomUUID()
    const em = new Date(agora).toISOString()
    const linha = { v: ESQUEMA_DECISOES, id, em, app: versaoApp, ...e }
    appendFileSync(join(pasta, `${em.slice(0, 10)}.jsonl`), `${JSON.stringify(linha)}\n`)
    return id
  } catch {
    return ''
  }
}

// Palavras inteiras para o positivo; raízes para o negativo ("não funcion" pega "não funcionou").
const POSITIVA = /\b(perfeito|show|otimo|ótimo|excelente|isso mesmo|isso a[ií]|valeu|gostei|massa|funcionou|deu certo|exatamente)\b|\bobrigad/i
const NEGATIVA = /n[aã]o (era|é|e) isso|errad|errou|n[aã]o funcion|n[aã]o ficou|esquece|desfaz|\bvolta\b|\bpior\b|de novo n[aã]o|n[aã]o entendeu|quebrou/i

/** Reação do usuário na mensagem seguinte: o rótulo implícito mais barato que existe. */
export function reacaoDe(texto: string): 'positiva' | 'negativa' | 'neutra' {
  const t = texto.slice(0, 400)
  const neg = NEGATIVA.test(t)
  const pos = POSITIVA.test(t)
  if (neg && !pos) return 'negativa'
  if (pos && !neg) return 'positiva'
  return 'neutra'
}
