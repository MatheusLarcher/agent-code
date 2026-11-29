// Mede o caminho da D36 (busca pela árvore: tema → direto obs/fast → busca no tema com peso por
// nível → grafo → temas ligados → corte) contra a busca achatada atual, nos 81 pedidos conferidos.
// 0 tokens. Saída fora do repositório.
//   npx esbuild scripts/arvore/medir-caminho-d36.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.d36.tmp.mjs
//   node scripts/arvore/.d36.tmp.mjs --pasta <memorias> --casos <casos.json> --conversas <conversas.json> --vetores <pasta> --sonnet <res-v3-top8-sonnet.json>
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buscarMemorias, type ContextoBusca, type OpcoesBusca } from '../../src/main/memoria/orquestracao/busca'
import { candidatasComSinais } from '../../src/main/memoria/orquestracao/escolhaModelo'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'

const arg = (k: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  if (i < 0) throw new Error(`falta --${k}`)
  return process.argv[i + 1]
}
interface Caso { id: string; pedido: string; esperadas: string[]; aceitaveis?: string[] }
const casos: Caso[] = JSON.parse(readFileSync(resolve(arg('casos')), 'utf8')).casos
const conversas: Record<string, string> = JSON.parse(readFileSync(resolve(arg('conversas')), 'utf8'))
const sonnet: Record<string, { escolhidas: string[] }> = JSON.parse(readFileSync(resolve(arg('sonnet')), 'utf8')).porCaso

/** Mesma conta de pontuar() (F1 com aceitáveis), como em cascata.py. */
function nota(esc: readonly string[], c: Caso): number {
  const s = new Set(esc)
  const esp = new Set(c.esperadas)
  const acc = new Set(c.aceitaveis ?? [])
  const atingidas = [...s].filter((x) => esp.has(x)).length
  const aceitas = [...s].filter((x) => !esp.has(x) && acc.has(x)).length
  const erros = s.size - atingidas - aceitas
  const acertos = atingidas + aceitas
  const prec = acertos + erros ? acertos / (acertos + erros) : esp.size ? null : 1
  const cob = esp.size ? atingidas / esp.size : 1
  return prec === null || prec + cob === 0 ? 0 : (2 * prec * cob) / (prec + cob)
}

const quantil = (v: number[], p: number): number => {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]
}

async function contexto(modelo: string): Promise<ContextoBusca> {
  return (await prepararBusca(resolve(arg('pasta')), { modelo, cacheDir: resolve(arg('vetores')) })).ctx
}

/** Para cada pedido: cosseno com cada memória (para converter cortes entre modelos por quantil). */
async function cossenos(ctx: ContextoBusca): Promise<number[]> {
  const out: number[] = []
  for (const c of casos.slice(0, 40)) {
    const q = await ctx.sentido.consulta(c.pedido)
    for (const f of ctx.fichas) out.push(ctx.sentido.relevancia(q, f.id))
  }
  return out
}
const forcasTemas = (ctx: ContextoBusca): number[] => ctx.sentido.temas().flatMap((t) => ctx.grafos.temasLigados(t).map((l) => l.forca))

async function rodar(nome: string, ctx: ContextoBusca, o: OpcoesBusca): Promise<void> {
  let dentro = 0, total = 0, soma = 0, qtd = 0, quietoCerto = 0, quietoTotal = 0
  const como: Record<string, number> = {}
  for (const c of casos) {
    const r = await buscarMemorias(c.pedido, ctx, { tema: null }, o, (conversas[c.id] ?? '').slice(-2500))
    for (const e of c.esperadas) { total++; if (r.escolhidas.includes(e)) dentro++ }
    soma += nota(r.escolhidas, c)
    qtd += r.escolhidas.length
    if (!c.esperadas.length) { quietoTotal++; if (!r.escolhidas.length) quietoCerto++ }
    for (const id of r.escolhidas) como[r.comoEntrou[id]] = (como[r.comoEntrou[id]] ?? 0) + 1
  }
  console.log(`${nome.padEnd(34)} certa no caminho ${(100 * dentro / total).toFixed(1)}% · nota sem IA ${(100 * soma / casos.length).toFixed(1)}% · ${(qtd / casos.length).toFixed(1)} por pedido · quieto quando não precisa ${quietoCerto}/${quietoTotal} · entrou por ${JSON.stringify(como)}`)
}

const mini = await contexto('Xenova/paraphrase-multilingual-MiniLM-L12-v2')
const e5 = await contexto('Xenova/multilingual-e5-small')

// Base: busca achatada de hoje (8 candidatas) e o Sonnet sobre elas.
let dentro = 0, total = 0
for (const c of casos) {
  const ids = (await candidatasComSinais(c.pedido, (conversas[c.id] ?? '').slice(-2500), e5, 8)).map((x) => x.ficha.id)
  for (const e of c.esperadas) { total++; if (ids.includes(e)) dentro++ }
}
console.log(`ATUAL achatada (8 candidatas)        certa entre as 8 ${(100 * dentro / total).toFixed(1)}% · Sonnet sobre elas: nota ${(100 * casos.reduce((s, c) => s + nota(sonnet[c.id]?.escolhidas ?? [], c), 0) / casos.length).toFixed(1)}%`)

// Cortes da D36 (feitos no MiniLM) levados ao mesmo ponto no e5, por quantil.
const cm = await cossenos(mini), ce = await cossenos(e5)
const fm = forcasTemas(mini), fe = forcasTemas(e5)
const emE5 = (v: number): number => quantil(ce, cm.filter((x) => x < v).length / cm.length)
const forcaE5 = quantil(fe, fm.filter((x) => x < 0.55).length / Math.max(1, fm.length))
const oE5: OpcoesBusca = { corteSentido: emE5(0.4), forcaTemaLigado: forcaE5 }
console.log(`cortes no e5: sentido ${oE5.corteSentido?.toFixed(3)} (= 0,40 no MiniLM) · tema ligado ${forcaE5.toFixed(3)} (= 0,55)`)
console.log(`temas: ${e5.sentido.temas().length} · memórias por nível: ${JSON.stringify(e5.fichas.reduce<Record<string, number>>((a, f) => ((a[f.nivel] = (a[f.nivel] ?? 0) + 1), a), {}))}`)

for (const max of [8, 3]) {
  await rodar(`D36 MiniLM, como desenhada (máx ${max})`, mini, { max })
  await rodar(`D36 e5, cortes convertidos (máx ${max})`, e5, { ...oE5, max })
  await rodar(`D36 e5, tema como peso (máx ${max})`, e5, { ...oE5, max, modoTema: 'peso' })
}

// Onde a árvore perde a certa: tema escolhido ≠ tema da memória certa, ou corte dentro do tema.
{
  const temaDe = new Map(e5.fichas.map((f) => [f.id, f.tema]))
  let temaErrado = 0, semTema = 0, cortada = 0, achou = 0
  for (const c of casos) {
    if (!c.esperadas.length) continue
    const r = await buscarMemorias(c.pedido, e5, { tema: null }, { ...oE5, max: 8 }, (conversas[c.id] ?? '').slice(-2500))
    for (const e of c.esperadas) {
      if (r.escolhidas.includes(e)) achou++
      else if (!r.tema) semTema++
      else if (r.tema !== temaDe.get(e)) temaErrado++
      else cortada++
    }
  }
  console.log(`e5 · certa: achou ${achou} · perdeu por tema errado ${temaErrado} · sem tema ${semTema} · cortada dentro do tema certo ${cortada}`)
}

// Etapa 0 melhor: o tema vem das memórias que a busca achatada acha primeiro (árvore segue igual).
{
  const temaDe = new Map(e5.fichas.map((f) => [f.id, f.tema]))
  for (const [nome, k] of [['tema da 1ª candidata', 1], ['tema mais comum nas 3 primeiras', 3], ['tema mais comum nas 5 primeiras', 5]] as const) {
    for (const max of [8, 3]) {
      let certoTema = 0, nTema = 0, dentro = 0, total = 0, soma = 0, quieto = 0, nQuieto = 0
      for (const c of casos) {
        const conv = (conversas[c.id] ?? '').slice(-2500)
        const top = (await candidatasComSinais(c.pedido, conv, e5, k)).map((x) => x.ficha.tema)
        const cont = new Map<string, number>()
        top.forEach((t, i) => cont.set(t, (cont.get(t) ?? 0) + (k - i)))
        const tema = [...cont].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
        const r = await buscarMemorias(c.pedido, e5, { tema }, { ...oE5, max, folgaTema: 99 }, conv)
        for (const e of c.esperadas) { total++; nTema++; if (r.escolhidas.includes(e)) dentro++; if (tema === temaDe.get(e)) certoTema++ }
        soma += nota(r.escolhidas, c)
        if (!c.esperadas.length) { nQuieto++; if (!r.escolhidas.length) quieto++ }
      }
      console.log(`${nome.padEnd(32)} máx ${max}: tema certo ${(100 * certoTema / nTema).toFixed(1)}% · certa no caminho ${(100 * dentro / total).toFixed(1)}% · nota sem IA ${(100 * soma / casos.length).toFixed(1)}% · quieto ${quieto}/${nQuieto}`)
    }
  }
}
