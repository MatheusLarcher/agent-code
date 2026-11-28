// Candidatas de cada pedido com os sinais crus da busca (D60), para calibrar pesos e corte fora
// do app (calibrar-corte.mjs). Sem IA, 0 tokens. A saída fica FORA do repositório.
//
//   npx esbuild scripts/arvore/exportar-candidatas.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.candidatas.tmp.mjs
//   node scripts/arvore/.candidatas.tmp.mjs --nome <acervo> --pasta <memorias> --casos <casos.json> --saida <arquivo.json> [--cache-vetores <pasta>] [--modelo <id>] [--top 40]
//        [--pedidos <pedidos.json>]  com a sessão de cada pedido: sinal do ASSUNTO DA CONVERSA (até 8 mensagens suas antes + fim da última resposta)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { lerCasos } from '../medicoes/avaliar-escolha-memorias-metricas'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'

const arg = (k: string, def?: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  const v = i >= 0 ? process.argv[i + 1] : def
  if (v === undefined) throw new Error(`falta --${k}`)
  return v
}
const casos = lerCasos(JSON.parse(readFileSync(resolve(arg('casos')), 'utf8').replace(/^﻿/, '')))
const modelo = process.argv.includes('--modelo') ? arg('modelo') : undefined
const cacheDir = process.argv.includes('--cache-vetores') ? resolve(arg('cache-vetores')) : undefined
const top = Number(arg('top', '40'))

const { ctx } = await prepararBusca(resolve(arg('pasta')), { cacheDir, modelo })
const fichas = ctx.fichas.filter((f) => !f.sempre)
const sempre = ctx.fichas.filter((f) => f.sempre).map((f) => f.id)
const tipoDe = (texto: string): string | null => /^\s*type:\s*(\S+)/m.exec(texto)?.[1] ?? null

// Histórico da conversa de cada pedido, lido da sessão original do Claude Code.
const pedidos: Array<{ id: string; sessao: string }> = process.argv.includes('--pedidos') ? JSON.parse(readFileSync(resolve(arg('pedidos')), 'utf8')) : []
const raizSess = join(homedir(), '.claude', 'projects')
const pastasSess = existsSync(raizSess) ? readdirSync(raizSess).map((d) => join(raizSess, d)) : []
const norm = (t: string): string => t.replace(/\s+/g, ' ').trim()
function historico(id: string, pedido: string): { sessao: string | null; texto: string } {
  const sessao = pedidos.find((p) => p.id === id)?.sessao ?? null
  const arq = sessao ? pastasSess.map((d) => join(d, `${sessao}.jsonl`)).find((f) => existsSync(f)) : undefined
  if (!arq) return { sessao, texto: '' }
  const msgs: Array<{ quem: string; t: string }> = []
  for (const l of readFileSync(arq, 'utf8').split('\n')) {
    let j: { type?: string; message?: { content?: unknown } }
    try { j = JSON.parse(l) } catch { continue }
    if (!j.message || (j.type !== 'user' && j.type !== 'assistant')) continue
    const c = j.message.content
    const t = norm(typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join(' ') : '')
    if (t && !t.startsWith('<') && !t.startsWith('[Request interrupted')) msgs.push({ quem: j.type, t })
  }
  const i = msgs.findIndex((m) => m.quem === 'user' && m.t.startsWith(norm(pedido).slice(0, 60)))
  if (i < 0) return { sessao, texto: '' }
  const antes = msgs.slice(0, i)
  const minhas = antes.filter((m) => m.quem === 'user').slice(-8).map((m) => m.t.slice(0, 300))
  const resp = [...antes].reverse().find((m) => m.quem === 'assistant')?.t.slice(-300) ?? ''
  return { sessao, texto: [...minhas, resp].filter(Boolean).join('\n').slice(-2500) }
}

const saida = []
for (const c of casos) {
  const texto = c.conversa ? `${c.pedido}\n${c.conversa.slice(-600)}` : c.pedido
  const q = await ctx.sentido.consulta(texto)
  const qPedido = await ctx.sentido.consulta(c.pedido)
  const lex = ctx.catalogo.buscarMemorias(texto).filter((l) => fichas.some((f) => f.id === l.id))
  const rLex = new Map(lex.map((l, i) => [l.id, { rank: i + 1, nota: l.nota }]))
  const sem = fichas.map((f) => ({ id: f.id, cos: ctx.sentido.relevancia(q, f.id), cosPedido: ctx.sentido.relevancia(qPedido, f.id) }))
  sem.sort((a, b) => b.cos - a.cos)
  const rSem = new Map(sem.map((s, i) => [s.id, i + 1]))
  const ids: string[] = [...new Set([...sem.slice(0, top).map((s) => s.id), ...lex.slice(0, top).map((l) => l.id)])]
  const porId = new Map(sem.map((s) => [s.id, s]))
  const h = historico(c.id, c.pedido)
  const qConv = h.texto ? await ctx.sentido.consulta(h.texto) : null
  const lexConv = h.texto ? ctx.catalogo.buscarMemorias(h.texto).filter((l) => fichas.some((f) => f.id === l.id)) : []
  const rLexConv = new Map(lexConv.map((l, i) => [l.id, i + 1]))
  if (qConv) for (const l of lexConv.slice(0, top)) if (!ids.includes(l.id)) ids.push(l.id)
  if (qConv) for (const s2 of [...fichas].map((f) => ({ id: f.id, cos: ctx.sentido.relevancia(qConv, f.id) })).sort((a, b) => b.cos - a.cos).slice(0, top)) if (!ids.includes(s2.id)) ids.push(s2.id)
  saida.push({
    id: c.id,
    sessao: h.sessao,
    temHistorico: !!h.texto,
    pedido: c.pedido,
    conversa: c.conversa ?? null,
    tags: c.tags ?? [],
    esperadas: c.esperadas,
    aceitaveis: c.aceitaveis,
    candidatas: ids.map((id) => {
      const f = fichas.find((x) => x.id === id)!
      return { id, cosConv: qConv ? ctx.sentido.relevancia(qConv, id) : null, rLexConv: rLexConv.get(id) ?? null, cos: porId.get(id)!.cos, cosPedido: porId.get(id)!.cosPedido, rSem: rSem.get(id)!, rLex: rLex.get(id)?.rank ?? null, notaLex: rLex.get(id)?.nota ?? 0, tema: f.tema, tipo: tipoDe(readFileSync(resolve(arg('pasta'), id), 'utf8')) }
    })
  })
}
writeFileSync(resolve(arg('saida')), JSON.stringify({ acervo: arg('nome'), modelo: modelo ?? 'padrão', memorias: fichas.length, sempre, casos: saida }))
console.log(`${arg('nome')}: ${saida.length} pedidos, ${fichas.length} memórias → ${arg('saida')}`)
