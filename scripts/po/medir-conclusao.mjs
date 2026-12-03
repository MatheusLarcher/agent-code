// Só leitura: as conclusões "pelo padrão" do PO (motivo "entregue: o turno terminou…") e quantas
// voltaram a ficar abertas depois (sinal de que o cartão não estava pronto), frente às conclusões
// com motivo concreto. Uso: node scripts/po/medir-conclusao.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55454, async (q) => {
  const linhas = q(`
    SELECT CASE WHEN e.note LIKE 'entregue:%' THEN 'padrao' ELSE 'com motivo' END tipo,
      count(*) n,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM board_item_events d WHERE d.board_item_id = e.board_item_id AND d.ordinal > e.ordinal
        AND d.kind = 'status_changed' AND d.to_status IN ('pending','in_progress'))) reabertos
    FROM board_item_events e WHERE e.kind = 'status_changed' AND e.to_status = 'completed' AND e.actor = 'po' GROUP BY 1`)
  for (const r of linhas) console.log(`  conclusões ${r.tipo.padEnd(10)}: ${String(r.n).padStart(3)} · reabertas depois: ${r.reabertos}`)
  const padraoRetomado = q(`SELECT count(*) n FROM board_item_events e WHERE e.kind = 'status_changed' AND e.to_status = 'completed' AND e.note LIKE 'entregue:%'
      AND (SELECT p.note FROM board_item_events p WHERE p.board_item_id = e.board_item_id AND p.ordinal < e.ordinal AND p.kind = 'status_changed' ORDER BY p.ordinal DESC LIMIT 1) LIKE 'o usu_rio retomou%'`)[0]
  console.log(`  conclusões pelo padrão logo depois de uma retomada automática: ${padraoRetomado.n}`)
})
