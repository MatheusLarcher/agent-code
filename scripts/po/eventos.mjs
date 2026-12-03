// Só leitura: de onde vêm os eventos do quadro (por tipo, autor, nota e por dia) e os cartões com mais eventos.
// Uso: node scripts/po/eventos.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55441, async (q) => {
  const show = (titulo, rows) => {
    console.log(`\n== ${titulo}`)
    for (const r of rows) console.log('  ' + Object.values(r).map((v) => String(v ?? '').slice(0, 90)).join(' | '))
  }
  show('por tipo/autor', q(`SELECT kind, actor, count(*) n FROM board_item_events GROUP BY 1,2 ORDER BY n DESC LIMIT 12`))
  show('por nota (as mais repetidas)', q(`SELECT left(coalesce(note,''),80) nota, count(*) n FROM board_item_events GROUP BY 1 ORDER BY n DESC LIMIT 8`))
  show('por dia', q(`SELECT to_char(at,'YYYY-MM-DD') dia, count(*) n FROM board_item_events GROUP BY 1 ORDER BY 1`))
  show('cartões com mais eventos', q(`SELECT e.board_item_id, count(*) n, left(coalesce(b.po_title,b.source_title),50) titulo, b.dismissed_at IS NOT NULL dispensado FROM board_item_events e LEFT JOIN board_items b ON b.id=e.board_item_id GROUP BY 1,3,4 ORDER BY n DESC LIMIT 8`))
})
