// Confere a limpeza das dispensas repetidas (postgresRepository.pruneRepeatedDismissals) numa CÓPIA do
// banco: roda o DELETE dentro de uma transação, conta e desfaz (ROLLBACK). O banco do app não é tocado.
// Uso: node scripts/po/conferir-limpeza.mjs [teste|principal]
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { INSTANCIAS, instancia, lerBanco, pgBin } from '../analise-conversas/banco.mjs'

const NOTA = 'concluído há mais de 5 dias'
const DELETE = `DELETE FROM board_item_events WHERE id IN (
  SELECT id FROM (
    SELECT id, kind, actor, note, lag(kind) OVER w AS prev_kind, lag(actor) OVER w AS prev_actor, lag(note) OVER w AS prev_note
    FROM board_item_events
    WHERE board_item_id IN (SELECT board_item_id FROM board_item_events WHERE kind = 'dismissed' AND actor = 'system' AND note = '${NOTA}' GROUP BY board_item_id HAVING count(*) > 1)
    WINDOW w AS (PARTITION BY board_item_id ORDER BY ordinal)) x
  WHERE kind = 'dismissed' AND actor = 'system' AND note = '${NOTA}' AND prev_kind = 'dismissed' AND prev_actor = 'system' AND prev_note = '${NOTA}')`

const nome = instancia(process.argv[2] ?? 'teste')
const PORTA = 55450
await lerBanco(INSTANCIAS[nome].pgdata, PORTA, async () => {
  const sql = `BEGIN;
SELECT 'antes: ' || count(*) FROM board_item_events;
${DELETE};
SELECT 'depois: ' || count(*) FROM board_item_events;
SELECT 'dispensas automáticas por cartão (máximo): ' || coalesce(max(n), 0) FROM (SELECT count(*) n FROM board_item_events WHERE kind = 'dismissed' AND actor = 'system' AND note = '${NOTA}' GROUP BY board_item_id) y;
SELECT 'cartões dispensados sem nenhum evento de dispensa: ' || count(*) FROM board_items b WHERE b.dismissed_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM board_item_events e WHERE e.board_item_id = b.id AND e.kind = 'dismissed');
ROLLBACK;`
  const out = execFileSync(join(pgBin(), process.platform === 'win32' ? 'psql.exe' : 'psql'),
    ['-h', '127.0.0.1', '-p', String(PORTA), '-U', 'agentcode', '-d', 'agent-code', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, env: { ...process.env, PGCLIENTENCODING: 'UTF8' } }).toString('utf8')
  console.log(out.trim())
})
