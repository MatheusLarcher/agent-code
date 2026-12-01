/**
 * Registro de uso da escolha de memórias (P42): uma linha JSON por mensagem num arquivo desta
 * máquina — candidatas, o que o Sonnet escolheu, o que foi enviado e o que o modelo em observação
 * teria feito. Sem o texto do pedido nem da conversa (podem ter senha colada). Serve para
 * diagnosticar o modelo e achar os casos para o usuário conferir (scripts/arvore/uso-memorias.mjs).
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getCacheInfo } from '../../store'
import type { ResumoPeriodo, ResumoUso } from '../../../shared/monitorMemorias'

const LIMITE_BYTES = 5 * 1024 * 1024

export function arquivoUso(): string {
  return join(getCacheInfo().localDir, 'memoria-uso.jsonl')
}

/** Acrescenta uma linha; acima de 5 MB o arquivo atual vira `.1` (guarda um anterior). */
export function registrarUso(linha: Record<string, unknown>, arquivo = arquivoUso()): void {
  const dir = join(arquivo, '..')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  if (existsSync(arquivo) && statSync(arquivo).size > LIMITE_BYTES) renameSync(arquivo, `${arquivo}.1`)
  appendFileSync(arquivo, JSON.stringify(linha) + '\n')
}

const media = (v: number[]): number | null => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null)

const lerLinhas = (texto: string): Record<string, unknown>[] =>
  texto.split('\n').flatMap((l) => {
    try {
      return l.trim() ? [JSON.parse(l) as Record<string, unknown>] : []
    } catch {
      return [] // linha quebrada (app fechado no meio da gravação): ignora
    }
  })

/**
 * O painel do Monitor (4.4), só tempos médios — hoje e últimos 7 dias. Da escolha das memórias vem o
 * registro de uso (só mensagens do usuário); da resposta do agente, as linhas `turn-timing` do
 * sessions.log (marcos `firstDelta` = começou a responder, `result` = terminou).
 */
export function resumoDoUso(textoUso: string, textoSessoes = '', agora = Date.now()): ResumoUso {
  const inicioHoje = new Date(agora).setHours(0, 0, 0, 0)
  const usos = lerLinhas(textoUso).filter((l) => (l.sujeito ?? 'user') === 'user')
  const turnos = lerLinhas(textoSessoes).filter((l) => l.event === 'turn-timing')
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const periodo = (desde: number): ResumoPeriodo => {
    const us = usos.filter((l) => Date.parse(String(l.em)) >= desde)
    const ts = turnos.filter((l) => Date.parse(String(l.at)) >= desde).map((l) => (l.ms ?? {}) as Record<string, unknown>)
    const ms = (ls: Record<string, unknown>[], k: string): number[] => ls.map((l) => num(l[k])).filter((v): v is number => v !== null)
    return {
      mensagens: us.length,
      msAcharMemoria: media(ms(us.filter((l) => Array.isArray(l.enviadas) && l.enviadas.length > 0), 'msTotal')),
      msEscolha: media(ms(us, 'msTotal')),
      msComecarResposta: media(ms(ts, 'firstDelta')),
      msResposta: media(ms(ts, 'result'))
    }
  }
  return { hoje: periodo(inicioHoje), semana: periodo(agora - 7 * 86_400_000) }
}

/**
 * Último envio de cada memória (P66, D28/D30): fast e curto são as memórias EM USO agora, não só as
 * escritas há pouco. Cada linha do registro com `enviadas` conta como uso daquelas memórias.
 * Vai para a ficha como `ultimoUsoEm` — o nível sai da data mais recente entre criação, modificação e uso.
 */
export function ultimoUsoPorMemoria(texto: string): Map<string, { ultimoUsoEm: number }> {
  const out = new Map<string, { ultimoUsoEm: number }>()
  for (const l of lerLinhas(texto)) {
    const quando = Date.parse(String(l.em))
    if (!Number.isFinite(quando) || !Array.isArray(l.enviadas)) continue
    for (const id of l.enviadas) {
      if (typeof id !== 'string') continue
      if ((out.get(id)?.ultimoUsoEm ?? -Infinity) < quando) out.set(id, { ultimoUsoEm: quando })
    }
  }
  return out
}
