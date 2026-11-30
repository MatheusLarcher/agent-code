// A parte SEM IA da revisão (po/esperaRevisao.ts) nos cartões reais que esperam o usuário: há quanto
// tempo e se uma resposta posterior do agente fala do cartão como feito. Só leitura, numa cópia do banco.
// Uso: npx tsx scripts/po/medir-espera.ts [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'
import { respostasDepois, trechosDoCartao } from '../../src/main/po/esperaRevisao'

interface Linha { titulo: string; conv: string; atualizado: string }
interface Msg { conv: string; kind: string; ts: number | null; text: string | null; injected: boolean | null }
const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55457, async (q: (sql: string) => unknown[]) => {
  const cards = q(`SELECT coalesce(po_title, source_title) titulo, conversation_id conv, updated_at atualizado FROM board_items
     WHERE dismissed_at IS NULL AND coalesce(po_status, source_status) = 'pending' AND (po_user_action IS NOT NULL OR po_reason LIKE 'aguardando autoriza%')`) as Linha[]
  const convs = [...new Set(cards.map((c) => c.conv))].map((c) => `'${c.replace(/'/g, '')}'`).join(',')
  const msgs = q(`SELECT c.conversation_id conv, m->>'kind' kind, (m->>'ts')::bigint ts, m->>'text' AS text, (m->>'injected')::boolean injected
     FROM conversations c, jsonb_array_elements(c.payload->'messages') m WHERE c.conversation_id IN (${convs}) AND m->>'kind' IN ('user','assistant-text')`) as Msg[]
  let marcados = 0
  for (const c of cards) {
    const daConv = msgs.filter((m) => m.conv === c.conv).map((m) => ({ kind: m.kind, ts: m.ts ?? undefined, text: m.text ?? undefined, injected: !!m.injected }))
    const depois = respostasDepois(daConv, Date.parse(c.atualizado))
    const trechos = trechosDoCartao(c.titulo, depois)
    if (trechos.length) marcados++
    console.log(`${String(trechos.length).padStart(2)} trecho(s) para a IA · ${depois.length} resposta(s) depois · ${c.titulo.slice(0, 60)}`)
  }
  console.log(`\n${marcados} de ${cards.length} cartões com trechos da conversa para a IA ler`)
})
