// Só leitura: os cartões que dizem esperar o usuário — há quanto tempo, por quê e o que pedem.
// Uso: node scripts/po/esperam-voce.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55455, async (q) => {
  const rows = q(`SELECT left(coalesce(po_title, source_title), 55) titulo, round(extract(epoch FROM now() - updated_at) / 3600) horas,
      CASE WHEN po_reason LIKE 'aguardando autoriza%' THEN 'autorizar' ELSE 'responder' END tipo, left(coalesce(po_user_action, ''), 70) pede
    FROM board_items WHERE dismissed_at IS NULL AND coalesce(po_status, source_status) = 'pending'
      AND (po_user_action IS NOT NULL OR po_reason LIKE 'aguardando autoriza%') ORDER BY updated_at`)
  for (const r of rows) console.log(`  ${String(r.horas).padStart(4)} h · ${r.tipo.padEnd(9)} · ${r.titulo} — ${r.pede}`)
  console.log(`  total: ${rows.length}`)
})
