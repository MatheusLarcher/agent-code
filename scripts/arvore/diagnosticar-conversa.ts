// Diagnóstico de uma conversa real: refaz a escolha de memórias de cada pedido com a conversa que o app via
// (o resumo de 2.500 caracteres: pedidos do usuário + respostas do agente, na ordem) e mostra, para as
// candidatas, os sinais e a chance — para achar POR QUE uma memória foi escolhida. Só leitura.
//
//   npx esbuild scripts/arvore/diagnosticar-conversa.ts --bundle --platform=node --format=esm --packages=external --loader:.json=json --outfile=scripts/arvore/.diag.tmp.mjs
//   node scripts/arvore/.diag.tmp.mjs <pasta-memorias> <pasta-modelos> <pasta-vetores> <monitor.jsonl> <conversa.json> <convId> [pedido1|pedido2…]
//
// conversa.json = [{ quem: 'user'|'assistant', txt, em }] (do banco); monitor.jsonl dá os pedidos crus.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { definirPastaModelos } from '../../src/main/memoryRanker'
import { candidatasComSinais, chance, lerModeloEscolha } from '../../src/main/memoria/orquestracao/escolhaModelo'
import { descerPorNivel } from '../../src/main/memoria/orquestracao/descida'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { lerCatalogoTemas } from '../../src/main/memoria/orquestracao/bibliotecarioTemas'
import { CATALOGO_TEMAS } from '../../src/main/memoria/orquestracao/fichas'
import modeloRaw from '../../src/main/memoria/orquestracao/modeloEscolha.json'

const [dirMem, dirModelos, dirVetores, arqMonitor, arqConversa, convId, filtro, arqUso] = process.argv.slice(2)
definirPastaModelos(dirModelos)
const modelo = lerModeloEscolha(modeloRaw)
const catalogo = existsSync(join(dirMem, CATALOGO_TEMAS)) ? lerCatalogoTemas(readFileSync(join(dirMem, CATALOGO_TEMAS), 'utf8')) : undefined

const execs = readFileSync(arqMonitor, 'utf8').trim().split('\n').map((l) => { try { return JSON.parse(l) } catch { return null } })
  .filter((e) => e && e.convId === convId && e.origem === 'mensagem' && e.pedido)
const respostas = (JSON.parse(readFileSync(arqConversa, 'utf8')) as Array<{ quem: string; txt: string; em: string }>).filter((m) => m.quem === 'assistant')
// O resumo como o app monta: "Usuário: …" e "Assistente: …", do fim para trás até 2.500 caracteres.
type Item = { quem: 'Usuário' | 'Assistente'; txt: string; t: number }
const linha = [
  ...execs.map((e) => ({ quem: 'Usuário' as const, txt: e.pedido as string, t: Date.parse(e.em) })),
  ...respostas.map((r) => ({ quem: 'Assistente' as const, txt: r.txt, t: Date.parse(r.em.replace(' ', 'T').replace(/-03$/, '-03:00')) }))
].sort((a, b) => a.t - b.t)
function resumoAte(t: number, max = 2500): string {
  const ant: Item[] = linha.filter((x) => x.t < t)
  const kept: string[] = []
  let usado = 0
  for (let i = ant.length - 1; i >= 0; i--) {
    const s = `${ant[i].quem}: ${ant[i].txt}`
    if (usado + s.length + 2 > max) { if (max - usado > 200) kept.push(s.slice(0, max - usado - 3) + '…'); break }
    kept.push(s); usado += s.length + 2
  }
  return kept.reverse().join('\n\n')
}

// O uso (memoria-uso.jsonl) mexe no nível: memória mandada hoje vira "fast" (D85). Só o uso ANTES de cada
// pedido conta — por isso o índice é refeito por pedido.
// Mesma conta de ultimoUsoPorMemoria (registroUso.ts, que puxa o Electron): a última vez que cada memória foi mandada.
function ultimoUsoPorMemoria(texto: string): Map<string, { ultimoUsoEm: number }> {
  const out = new Map<string, { ultimoUsoEm: number }>()
  for (const l of texto.split(/\r?\n/)) {
    let r: { em?: string; enviadas?: unknown }
    try { r = JSON.parse(l) } catch { continue }
    const quando = Date.parse(String(r.em))
    if (!Number.isFinite(quando) || !Array.isArray(r.enviadas)) continue
    for (const id of r.enviadas) if (typeof id === 'string' && quando > (out.get(id)?.ultimoUsoEm ?? -Infinity)) out.set(id, { ultimoUsoEm: quando })
  }
  return out
}
const usoBruto = arqUso && existsSync(arqUso) ? readFileSync(arqUso, 'utf8') : ''
const usoAte = (t: number) => ultimoUsoPorMemoria(usoBruto.split('\n').filter((l) => { try { return Date.parse(JSON.parse(l).em) < t } catch { return false } }).join('\n'))
const alvo = filtro ? filtro.split('|') : null
for (const e of execs) {
  if (alvo && !alvo.some((a) => (e.pedido as string).includes(a))) continue
  const conversa = resumoAte(Date.parse(e.em))
  const datas = usoAte(Date.parse(e.em))
  const { ctx } = await prepararBusca(dirMem, { modelo: 'Xenova/multilingual-e5-small', cacheDir: dirVetores, datas, hoje: Date.parse(e.em) })
  const nivelDe = (id: string) => ctx.fichas.find((f) => f.id === id)?.nivel
  console.log(`\n=== "${(e.pedido as string).slice(0, 90)}"  (conversa: ${conversa.length} caracteres; o app escolheu: ${JSON.stringify(e.enviadas)})`)
  for (const [rotulo, conv] of [['com a conversa', conversa], ['só o pedido', '']] as const) {
    const d = await descerPorNivel(e.pedido, conv, ctx, modelo, { palavrasPorTema: catalogo })
    const cands = await candidatasComSinais(e.pedido, conv, ctx, 20)
    for (const id of (e.enviadas ?? []) as string[]) {
      const todas = await candidatasComSinais(e.pedido, '', ctx, ctx.fichas.length)
      const c = todas.find((x) => x.ficha.id === id)
      console.log(`     (o app mandou ${id}: nível ${nivelDe(id)}; pelo PEDIDO sozinho fica em ${c?.f.posicao ?? '?'}º de ${todas.length} · posição por palavras ${c?.f.rLexPedido} · por sentido ${c?.f.rSemPedido})`)
    }
    console.log(`  [${rotulo}] tema ${d.tema} (${d.temaPor}) · parou em ${d.parouEm} · injetaria ${JSON.stringify(d.injetar)} · IA? ${d.precisaIA}`)
    for (const c of cands.slice(0, 4)) {
      const f = c.f
      console.log(`     ${c.ficha.id.padEnd(58).slice(0, 58)} [${nivelDe(c.ficha.id)}] chance ${chance(modelo, f).toFixed(2)} · cosPedido ${f.cosPedido.toFixed(3)} · cosConversa ${f.cosConversa.toFixed(3)} · rLexPedido ${f.rLexPedido} · rLexConversa ${f.rLexConversa} · posição ${f.posicao}`)
    }
  }
}
