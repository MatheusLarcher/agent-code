// Valida a revisão com IA (po/esperaRevisao.ts) nos cartões reais que esperam o usuário há 24 h+: monta
// a MESMA pergunta do app (memórias e trechos) e manda ao modelo pelo Claude CLI embutido. Gasta tokens
// (~1,5 mil por cartão, no máximo --max cartões). Banco numa cópia; vetores numa cópia do cache.
// Uso:
//   npx esbuild scripts/po/validar-revisao.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/po/.vr.tmp.mjs
//   node scripts/po/.vr.tmp.mjs --memorias <pasta> --modelos <pasta> --cache <cópia do cache> [--max 12]
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import type { BoardItem } from '../../src/shared/ipc'
import { definirPastaModelos } from '../../src/main/memoryRanker'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { ESPERA_LEMBRETE_MS, ESPERA_MODELO, lerVeredito, perguntaRevisao, respostasDepois, trechosDoCartao } from '../../src/main/po/esperaRevisao'
import { INSTANCIAS, lerBanco } from '../analise-conversas/banco.mjs'

const arg = (n: string, padrao?: string): string => {
  const i = process.argv.indexOf(`--${n}`)
  const v = i >= 0 ? process.argv[i + 1] : padrao
  if (!v) throw new Error(`falta --${n}`)
  return v
}
definirPastaModelos(arg('modelos'))
const cli = createRequire(import.meta.url).resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude${process.platform === 'win32' ? '.exe' : ''}`)

interface Msg { conv: string; proj: string; kind: string; ts: number | null; text: string | null; injected: boolean | null }
const { cards, msgs } = (await lerBanco(INSTANCIAS.teste.pgdata, 55458, async (q: (sql: string) => unknown[]) => {
  const cards = q(`SELECT id, conversation_id "conversationId", project_id "projectId", po_title "poTitle", source_title "sourceTitle", po_user_action "poUserAction", po_reason "poReason", updated_at "updatedAt"
     FROM board_items WHERE dismissed_at IS NULL AND coalesce(po_status, source_status) = 'pending' AND (po_user_action IS NOT NULL OR po_reason LIKE 'aguardando autoriza%') ORDER BY updated_at`) as BoardItem[]
  // Todas as conversas dos projetos desses cartões (o app lê a do cartão e as outras do mesmo projeto).
  const msgs = q(`SELECT c.conversation_id conv, c.project_id::text proj, m->>'kind' kind, (m->>'ts')::bigint ts, m->>'text' AS text, (m->>'injected')::boolean injected
     FROM conversations c, jsonb_array_elements(c.payload->'messages') m WHERE m->>'kind' IN ('user','assistant-text')`) as Msg[]
  return { cards, msgs }
})) as { cards: BoardItem[]; msgs: Msg[] }

const { ctx } = await prepararBusca(arg('memorias'), { modelo: 'Xenova/multilingual-e5-small', cacheDir: arg('cache') })
const agora = Date.now()
let feitos = 0
for (const card of cards) {
  const desde = Date.parse(card.updatedAt)
  const titulo = card.poTitle ?? card.sourceTitle ?? ''
  const so = process.argv.includes('--so') ? arg('so').toLowerCase() : null
  if (agora - desde < ESPERA_LEMBRETE_MS || feitos >= Number(arg('max', '12')) || (so && !titulo.toLowerCase().includes(so))) continue
  feitos++
  const q = await ctx.sentido.consulta(`${titulo}. ${card.poUserAction ?? ''}`)
  const mems = ctx.fichas.map((f) => ({ f, cos: ctx.sentido.relevancia(q, f.id) })).sort((a, b) => b.cos - a.cos).slice(0, 3).map(({ f }) => ({ titulo: f.titulo, texto: f.gancho || f.texto }))
  const porConv = new Map<string, Msg[]>()
  for (const m of msgs.filter((x) => x.conv === card.conversationId || x.proj === card.projectId)) porConv.set(m.conv, [...(porConv.get(m.conv) ?? []), m])
  const conversas = [...porConv.values()].map((ms) => ms.map((m) => ({ kind: m.kind, ts: m.ts ?? undefined, text: m.text ?? undefined, injected: !!m.injected })))
  const trechos = trechosDoCartao(titulo, conversas.flatMap((c) => respostasDepois(c, desde)))
  const horas = Math.round((agora - desde) / 3_600_000)
  if (process.argv.includes('--trechos')) for (const t of trechos) console.log(`   · ${t.slice(0, 160)}`)
  const resposta = execFileSync(cli, ['-p', '--model', ESPERA_MODELO, '--output-format', 'text'], { input: perguntaRevisao(card, horas, mems, trechos), env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }, maxBuffer: 1 << 20, timeout: 120_000 }).toString('utf8')
  const v = lerVeredito(resposta)
  console.log(`\n■ ${titulo}  (${horas} h, ${trechos.length} trecho(s))\n   → ${v ? `${v.sinal.toUpperCase()}: ${v.motivo}` : `fora do formato: ${resposta.trim().slice(0, 120)}`}`)
}
