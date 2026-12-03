// Mede a recuperação hierárquica por nível (descida.ts, D70) contra a busca achatada de hoje. 0 tokens.
//   A) 81 pedidos conferidos: tema certo, quantos o algoritmo decide sozinho e com que acerto,
//      e o final (algoritmo + Sonnet salvo onde precisa de IA) com o controle de "já enviada".
//   B) gatilhos das memórias como perguntas: cada gatilho é procurado num acervo SEM gatilhos
//      (senão a busca acha a memória só porque o texto é igual) — teste pessimista e honesto.
// Grava o registro de passos de cada pergunta (para o Monitor de memórias abrir).
//
//   npx esbuild scripts/arvore/medir-descida.ts --bundle --platform=node --format=esm --packages=external --loader:.json=json --outfile=scripts/arvore/.descida.tmp.mjs
//   node scripts/arvore/.descida.tmp.mjs --raiz ~/agent-code-medicao-reorg --pedidos ~/agent-code-ambiente-real/pedidos.json --saida <pasta>
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { lerCatalogoTemas } from '../../src/main/memoria/orquestracao/bibliotecarioTemas'
import { descerPorNivel, type ResultadoDescida } from '../../src/main/memoria/orquestracao/descida'
import { candidatasComSinais, ESCOLHA_NOVA_SENTIDO, lerModeloEscolha } from '../../src/main/memoria/orquestracao/escolhaModelo'
import { CATALOGO_TEMAS } from '../../src/main/memoria/orquestracao/fichas'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import modeloRaw from '../../src/main/memoria/orquestracao/modeloEscolha.json'

const arg = (k: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  if (i < 0) throw new Error(`falta --${k}`)
  return resolve(process.argv[i + 1].replace(/^~/, process.env.HOME ?? '~'))
}
const raiz = arg('raiz')
const saida = arg('saida')
mkdirSync(saida, { recursive: true })
const modelo = lerModeloEscolha(modeloRaw)
interface Caso { id: string; pedido: string; esperadas: string[]; aceitaveis?: string[] }
const casos: Caso[] = JSON.parse(readFileSync(join(raiz, 'casos-d68.json'), 'utf8')).casos
const conversas: Record<string, string> = JSON.parse(readFileSync(join(raiz, 'conversas.json'), 'utf8'))
const sonnet: Record<string, { escolhidas: string[] }> = JSON.parse(readFileSync(join(raiz, 'res-v3-top8-sonnet.json'), 'utf8')).porCaso
const pedidosMeta: Array<{ id: string; sessao: string; quando: string }> = JSON.parse(readFileSync(arg('pedidos'), 'utf8'))
const meta = new Map(pedidosMeta.map((p) => [p.id, p]))
const memDir = join(raiz, 'memorias')
const catalogo = existsSync(join(memDir, CATALOGO_TEMAS)) ? lerCatalogoTemas(readFileSync(join(memDir, CATALOGO_TEMAS), 'utf8')) : undefined
const pct = (a: number, b: number): string => `${b ? ((100 * a) / b).toFixed(1) : '-'}%`

// ---------- A) 81 pedidos ----------
const ctx = (await prepararBusca(memDir, { modelo: ESCOLHA_NOVA_SENTIDO, cacheDir: join(raiz, 'vetores') })).ctx
const temaDe = new Map(ctx.fichas.map((f) => [f.id, f.tema]))
const porCaso: Record<string, ResultadoDescida> = {}
let temaCerto = 0, comEsperada = 0, sozinho = 0, sozinhoCerto = 0, sozinhoErrado = 0, ms: number[] = []
let esperadaAoAlcance = 0, nEsperadas = 0, chatoCerta = 0
for (const c of casos) {
  const conv = (conversas[c.id] ?? '').slice(-2500)
  const r = await descerPorNivel(c.pedido, conv, ctx, modelo, { palavrasPorTema: catalogo, palavraExclusiva: !process.argv.includes('--sem-exclusiva') })
  porCaso[c.id] = r
  ms.push(r.msTotal)
  if (c.esperadas.length) {
    comEsperada++
    if (c.esperadas.some((e) => temaDe.get(e) === r.tema)) temaCerto++
  }
  const ok = new Set([...c.esperadas, ...(c.aceitaveis ?? [])])
  if (!r.precisaIA) {
    sozinho++
    if (r.injetar.every((id) => ok.has(id))) sozinhoCerto++
    else sozinhoErrado++
  }
  const flat = (await candidatasComSinais(c.pedido, conv, ctx, 8)).map((x) => x.ficha.id)
  for (const e of c.esperadas) {
    nEsperadas++
    if (r.injetar.includes(e) || r.duvida.includes(e)) esperadaAoAlcance++
    if (flat.includes(e)) chatoCerta++
  }
}
ms.sort((a, b) => a - b)
console.log(`A) 81 pedidos · ${ctx.fichas.length} memórias`)
console.log(`   tema certo: ${temaCerto}/${comEsperada} (${pct(temaCerto, comEsperada)})`)
console.log(`   algoritmo decidiu sozinho: ${sozinho}/81 · acertou ${sozinhoCerto} · errou ${sozinhoErrado}`)
console.log(`   memória certa ao alcance (injetada ou na dúvida): ${pct(esperadaAoAlcance, nEsperadas)} · busca achatada (8 candidatas): ${pct(chatoCerta, nEsperadas)}`)
console.log(`   tempo da descida: mediana ${ms[Math.floor(ms.length / 2)]} ms · pior ${ms[ms.length - 1]} ms`)

// final com o controle de "já enviada" (ordem real das sessões); onde precisa de IA, a resposta salva do Sonnet
{
  const ordem = [...casos].sort((a, b) => (meta.get(a.id)?.sessao ?? a.id).localeCompare(meta.get(b.id)?.sessao ?? b.id) || (meta.get(a.id)?.quando ?? '').localeCompare(meta.get(b.id)?.quando ?? ''))
  const simular = (decide: (c: Caso) => string[]): string => {
    const ja = new Map<string, Set<string>>()
    let sem = 0, nSem = 0, omis = 0, nCom = 0, ia = 0
    for (const c of ordem) {
      const se = meta.get(c.id)?.sessao ?? c.id
      const prev = ja.get(se) ?? new Set<string>()
      ja.set(se, prev)
      const env = decide(c)
      const novos = env.filter((m) => !prev.has(m))
      if (!c.esperadas.length) { nSem++; if (!novos.length) sem++ }
      else { nCom++; const emCtx = new Set([...prev, ...env]); if (!c.esperadas.some((e) => emCtx.has(e))) omis++ }
      env.forEach((m) => prev.add(m))
    }
    return `sem injeção certo ${sem}/${nSem} · omissões ${omis}/${nCom}`
  }
  console.log(`   HOJE (Sonnet sobre 8, toda mensagem): ${simular((c) => sonnet[c.id]?.escolhidas ?? [])} · IA em 81/81`)
  const ia = casos.filter((c) => porCaso[c.id].precisaIA).length
  console.log(`   DESCIDA (algoritmo; IA só onde precisa): ${simular((c) => (porCaso[c.id].precisaIA ? sonnet[c.id]?.escolhidas ?? [] : porCaso[c.id].injetar))} · IA em ${ia}/81`)
}

// ---------- B) gatilhos ----------
const semGat = join(saida, 'acervo-sem-gatilhos')
rmSync(semGat, { recursive: true, force: true })
cpSync(memDir, semGat, { recursive: true })
const gatilhos: Array<{ id: string; texto: string }> = []
const andar = (d: string): void => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    if (statSync(p).isDirectory()) { andar(p); continue }
    if (!n.endsWith('.md') || n === 'MEMORY.md') continue
    const t = readFileSync(p, 'utf8')
    const bloco = /^gatilhos:\n((?:[ \t]+-.*\n)+)/m.exec(t)
    if (!bloco) continue
    const id = p.slice(semGat.length + 1)
    for (const m of bloco[1].matchAll(/-\s*"?(.+?)"?\s*$/gm)) gatilhos.push({ id, texto: m[1] })
    writeFileSync(p, t.replace(bloco[0], ''))
  }
}
andar(semGat)
const ctxB = (await prepararBusca(semGat, { modelo: ESCOLHA_NOVA_SENTIDO, cacheDir: join(saida, 'vetores-sem-gatilhos') })).ctx
const temaB = new Map(ctxB.fichas.map((f) => [f.id, f.tema]))
let tB = 0, injB = 0, injErr = 0, alcB = 0, flatB = 0, iaB = 0
const passosB: Record<string, ResultadoDescida> = {}
for (const [i, g] of gatilhos.entries()) {
  const r = await descerPorNivel(g.texto, '', ctxB, modelo, { palavrasPorTema: catalogo, palavraExclusiva: !process.argv.includes('--sem-exclusiva') })
  passosB[`g${i}`] = r
  if (r.tema === temaB.get(g.id)) tB++
  if (r.precisaIA) iaB++
  if (r.injetar.includes(g.id)) injB++
  else if (r.injetar.length) injErr++
  if (r.injetar.includes(g.id) || r.duvida.includes(g.id)) alcB++
  if ((await candidatasComSinais(g.texto, '', ctxB, 8)).some((x) => x.ficha.id === g.id)) flatB++
}
const n = gatilhos.length
console.log(`B) ${n} gatilhos (acervo sem gatilhos)`)
console.log(`   tema certo ${pct(tB, n)} · injetou a certa sozinho ${pct(injB, n)} · injetou outra ${pct(injErr, n)} · precisou de IA ${pct(iaB, n)}`)
console.log(`   certa ao alcance ${pct(alcB, n)} · busca achatada (8 candidatas) ${pct(flatB, n)}`)

writeFileSync(join(saida, 'registro-81.json'), JSON.stringify(casos.map((c) => ({ id: c.id, pedido: c.pedido, esperadas: c.esperadas, ...porCaso[c.id] })), null, 1))
writeFileSync(join(saida, 'registro-gatilhos.json'), JSON.stringify(gatilhos.map((g, i) => ({ id: `g${i}`, pedido: g.texto, esperadas: [g.id], ...passosB[`g${i}`] })), null, 1))
console.log(`registros → ${saida}`)
