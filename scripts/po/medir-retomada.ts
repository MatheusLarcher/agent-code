// Mede a regra nova da retomada (boardModel.messageResumesCard) no histórico real: cada "o usuário
// retomou a conversa" gravado, com a mensagem que o disparou (a última sua antes do evento) e o que
// aconteceu DEPOIS com o cartão (o próximo evento de status dele). Só leitura, numa cópia do banco;
// não imprime texto de mensagem.
// Uso: npx tsx scripts/po/medir-retomada.ts [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'
import { messageResumesCard } from '../../src/main/board/boardModel'

interface Retomada { card: string; conv: string; at: string; po_title: string | null; source_title: string | null; po_note: string | null; depois: string | null }
interface Msg { conv: string; ts: number; text: string }

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55453, async (q: (sql: string) => unknown[]) => {
  const retomadas = q(`
    SELECT e.board_item_id card, b.conversation_id conv, e.at, b.po_title, b.source_title, b.po_note,
      (SELECT coalesce(n.note, n.to_status) FROM board_item_events n WHERE n.board_item_id = e.board_item_id AND n.ordinal > e.ordinal AND n.kind = 'status_changed' ORDER BY n.ordinal LIMIT 1) depois
    FROM board_item_events e JOIN board_items b ON b.id = e.board_item_id
    WHERE e.kind = 'status_changed' AND e.note LIKE 'o usu_rio retomou%'`) as Retomada[]
  const msgs = q(`SELECT c.conversation_id conv, (m->>'ts')::bigint ts, m->>'text' AS text FROM conversations c, jsonb_array_elements(c.payload->'messages') m
    WHERE m->>'kind' = 'user' AND coalesce((m->>'injected')::boolean, false) = false`) as Msg[]
  const porConv = new Map<string, Msg[]>()
  for (const m of msgs) porConv.set(m.conv, [...(porConv.get(m.conv) ?? []), m].sort((a, b) => a.ts - b.ts))

  // "Andou" = o próximo evento do cartão não é devolvê-lo para "a fazer" sem concluir.
  const andou = (r: Retomada): boolean => !!r.depois && !/terminou sem concluir|interrompido|tratou de outro assunto/.test(r.depois)
  const t = { total: 0, semMsg: 0, mantem: 0, mantemAndou: 0, corta: 0, cortaAndou: 0 }
  for (const r of retomadas) {
    const at = Date.parse(r.at)
    const msg = [...(porConv.get(r.conv) ?? [])].reverse().find((m) => m.ts <= at)
    t.total++
    if (!msg) { t.semMsg++; continue }
    if (messageResumesCard(msg.text)) { t.mantem++; if (andou(r)) t.mantemAndou++ } else { t.corta++; if (andou(r)) t.cortaAndou++ }
  }
  const depois = new Map<string, number>()
  for (const r of retomadas) {
    const k = (r.depois ?? '(nada depois)').replace(/[—:].*$/, '').slice(0, 60)
    depois.set(k, (depois.get(k) ?? 0) + 1)
  }
  console.log('O que aconteceu com o cartão depois da retomada:')
  for (const [k, n] of [...depois].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(4)}  ${k}`)
  // Variantes, para escolher com números: quantas retomadas cada uma mantém, e quantas dessas andaram.
  const APROVA = /^(sim|ok|okay|pode|manda|segue|siga|continua|continue|vai|isso|faz|faca|confirmo|aprovado|aprovo|perfeito|beleza|show|certo|bora|claro)\b/
  const norm = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
  const variantes: Record<string, (texto: string, r: Retomada) => boolean> = {
    'hoje (retoma tudo)': () => true,
    'regra do app: só aprovação explícita': (texto) => messageResumesCard(texto),
    'aprovação (mesma regra, conferência)': (texto) => APROVA.test(norm(texto)),
    'nunca retoma (o PO decide)': () => false
  }
  for (const [nomeV, f] of Object.entries(variantes)) {
    let mantem = 0, util = 0
    for (const r of retomadas) {
      const msg = [...(porConv.get(r.conv) ?? [])].reverse().find((m) => m.ts <= Date.parse(r.at))
      if (msg && f(msg.text, r)) { mantem++; if (andou(r)) util++ }
    }
    console.log(`  ${nomeV.padEnd(62)} mantém ${String(mantem).padStart(3)} · úteis ${String(util).padStart(2)} · vai-e-vem ${mantem - util}`)
  }
  console.log(`Retomadas gravadas: ${t.total} (sem mensagem achada: ${t.semMsg})`)
  console.log(`Regra nova MANTÉM: ${t.mantem} — dessas, o cartão andou de verdade em ${t.mantemAndou}`)
  console.log(`Regra nova CORTA:  ${t.corta} — dessas, o cartão andou em ${t.cortaAndou} (perda) e voltou sem andar em ${t.corta - t.cortaAndou} (vai-e-vem evitado)`)
})
