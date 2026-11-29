/**
 * Registro de uso da escolha de memórias (P42): uma linha JSON por mensagem num arquivo desta
 * máquina — candidatas, o que o Sonnet escolheu, o que foi enviado e o que o modelo em observação
 * teria feito. Sem o texto do pedido nem da conversa (podem ter senha colada). Serve para
 * diagnosticar o modelo e achar os casos para o Erick conferir (scripts/arvore/uso-memorias.mjs).
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getCacheInfo } from '../../store'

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
