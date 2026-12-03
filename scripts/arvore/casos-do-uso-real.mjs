// Gabarito APROXIMADO a partir do uso real (0 tokens): em cada turno de verdade, o banco do app
// guarda o pedido (context_turn.request) e quais memórias o seletor de hoje (Sonnet) escolheu
// (memories_json). Vira um casos.json no formato do avaliador: "a busca matemática acha o que o
// Sonnet achou?". Viés: o Sonnet não é perfeito — use como sinal, não como verdade.
// Só leitura: o banco é lido numa CÓPIA (scripts/analise-conversas/banco.mjs).
//
//   node scripts/arvore/casos-do-uso-real.mjs --pgdata <pasta do banco> --memorias <pasta de memórias> --saida <casos.json> [--max 120]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { lerBanco } from '../analise-conversas/banco.mjs'

const arg = (k, def) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : def
}
const pgdata = arg('pgdata')
const memorias = arg('memorias')
const saida = arg('saida')
const max = Number(arg('max', '120'))
if (!pgdata || !memorias || !saida) throw new Error('use --pgdata, --memorias e --saida')

const sempre = (rel) => {
  try {
    return /^\s*sempre:\s*["']?(true|sim)/im.test(readFileSync(join(memorias, rel), 'utf8').split(/\r?\n---/)[0])
  } catch {
    return false
  }
}

const linhas = await lerBanco(pgdata, 15495, async (q) =>
  q(`SELECT conv_id, turn_id, request, memories_json FROM context_turn
     WHERE jsonb_array_length(memories_json) > 0 AND length(request) BETWEEN 8 AND 4000
     ORDER BY started_at DESC`)
)
const casos = []
const vistos = new Set()
for (const l of linhas) {
  const pedido = String(l.request).trim()
  const chave = pedido.slice(0, 200)
  if (vistos.has(chave)) continue // o mesmo pedido repetido (retentativa) conta uma vez
  const esperadas = [...new Set(l.memories_json)].filter((p) => typeof p === 'string' && existsSync(join(memorias, p)) && !sempre(p))
  if (!esperadas.length) continue
  vistos.add(chave)
  casos.push({ id: `${l.conv_id}-${l.turn_id}`.slice(0, 60), pedido: pedido.slice(0, 2000), esperadas, nota: 'gabarito aproximado: escolha do Sonnet no uso real' })
  if (casos.length >= max) break
}
writeFileSync(saida, JSON.stringify({ casos }, null, 2))
console.log(`${casos.length} pedidos reais com memórias escolhidas (de ${linhas.length} turnos) → ${saida}`)
