// Para cada cartão que espera o usuário: as memórias mais parecidas (sentido e5 + palavras), a nota de
// sentido e se a memória é MAIS NOVA que o cartão — o gabarito para calibrar "pode já estar resolvido"
// (plano do PO, passo 2, 30/11). Só leitura: banco numa cópia, vetores numa cópia do cache.
// Uso:
//   npx esbuild scripts/po/cartoes-x-memorias.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/po/.cxm.tmp.mjs
//   node scripts/po/.cxm.tmp.mjs --memorias <pasta> --modelos <pasta dos modelos> --cache <cópia do cache de vetores>
import { definirPastaModelos } from '../../src/main/memoryRanker'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { INSTANCIAS, lerBanco } from '../analise-conversas/banco.mjs'

const arg = (n: string): string => {
  const i = process.argv.indexOf(`--${n}`)
  if (i < 0 || !process.argv[i + 1]) throw new Error(`falta --${n}`)
  return process.argv[i + 1]
}
definirPastaModelos(arg('modelos'))

interface Cartao { titulo: string; pede: string; atualizado: string }
const cartoes = (await lerBanco(INSTANCIAS.teste.pgdata, 55456, async (q: (sql: string) => unknown[]) =>
  q(`SELECT coalesce(po_title, source_title) titulo, coalesce(po_user_action, '') pede, updated_at atualizado FROM board_items
     WHERE dismissed_at IS NULL AND coalesce(po_status, source_status) = 'pending'
       AND (po_user_action IS NOT NULL OR po_reason LIKE 'aguardando autoriza%') ORDER BY updated_at`))) as Cartao[]

const { ctx } = await prepararBusca(arg('memorias'), { modelo: 'Xenova/multilingual-e5-small', cacheDir: arg('cache') })
const data = (ms: number | null): string => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')
for (const c of cartoes) {
  const texto = `${c.titulo}. ${c.pede}`
  const q = await ctx.sentido.consulta(texto)
  const lex = new Map(ctx.catalogo.buscarMemorias(texto).map((l, i) => [l.id, i + 1]))
  const top = ctx.fichas
    .map((f) => ({ f, cos: ctx.sentido.relevancia(q, f.id) }))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, 3)
  const doCartao = Date.parse(c.atualizado)
  console.log(`\n■ ${c.titulo}  (cartão: ${data(doCartao)})`)
  for (const { f, cos } of top) {
    const quando = Math.max(f.modificadaEm ?? 0, f.criadaEm ?? 0) || null
    console.log(`   ${cos.toFixed(3)} ${quando && quando > doCartao ? 'NOVA ' : 'velha'} lex#${lex.get(f.id) ?? '-'}  ${f.titulo.slice(0, 80)}  (${data(quando)})`)
  }
}
