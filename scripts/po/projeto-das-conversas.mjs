// Só leitura: o projeto do cartão no quadro × o projeto gravado em cada conversa (confere se "outras
// conversas do mesmo projeto" acha as certas). Uso: node scripts/po/projeto-das-conversas.mjs [teste|principal]
import { INSTANCIAS, instancia, lerBanco } from '../analise-conversas/banco.mjs'

const nome = instancia(process.argv[2] ?? 'teste')
await lerBanco(INSTANCIAS[nome].pgdata, 55459, async (q) => {
  console.log('cartões (projeto do quadro):')
  for (const r of q(`SELECT project_id, project_cwd, count(*) n FROM board_items GROUP BY 1, 2`)) console.log(`  ${r.project_id}  ${r.project_cwd}  (${r.n})`)
  console.log('conversas (projeto gravado):')
  for (const r of q(`SELECT conversation_id, project_id::text proj, payload->>'projectId' payload_proj, left(payload->>'title', 40) titulo FROM conversations WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 12`))
    console.log(`  ${r.conversation_id}  proj=${r.proj}  payload.projectId=${r.payload_proj}  ${r.titulo}`)
})
