// Só leitura: a forma do payload de uma conversa (chaves e tipos de mensagem), sem texto.
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55451, async (q) => {
  console.log(JSON.stringify(q(`SELECT DISTINCT jsonb_object_keys(payload) k FROM conversations`).map((r) => r.k)))
  console.log(JSON.stringify(q(`SELECT m->>'kind' kind, count(*) n FROM conversations, jsonb_array_elements(payload->'messages') m GROUP BY 1 ORDER BY n DESC`)))
  console.log(JSON.stringify(q(`SELECT DISTINCT jsonb_object_keys(m) k FROM conversations, jsonb_array_elements(payload->'messages') m WHERE m->>'kind' = 'user'`).map((r) => r.k)))
})
