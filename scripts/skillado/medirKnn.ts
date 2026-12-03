// Skillado por vizinhos: o pedido de agora parece com quais pedidos antigos, e que skills eles usaram?
// Validação "deixa um de fora" (cada caso é previsto sem ele mesmo no histórico) nos mesmos casos de medir.ts.
//
//   npx esbuild scripts/skillado/medirKnn.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.knn.tmp.mjs
//   node scripts/skillado/.knn.tmp.mjs <pasta-skills> <pasta-modelos> <casos.json>
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [pastaSkills, pastaModelos, arqCasos] = process.argv.slice(2)
const nomes = new Set(readdirSync(pastaSkills, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(pastaSkills, d.name, 'SKILL.md'))).map((d) => d.name))

type Caso = { fonte?: string; pedido: string; conversa: string; arquivos: string[]; skills: string[] }
const bruto = JSON.parse(readFileSync(arqCasos, 'utf8')) as { pos: Caso[]; neg: Caso[] }
const pos = bruto.pos.map((c) => ({ ...c, skills: [...new Set(c.skills.filter((s) => nomes.has(s)))] })).filter((c) => c.skills.length)
const neg = bruto.neg.map((c) => ({ ...c, skills: [] as string[] }))
const casos = [...pos, ...neg]

const { env, pipeline } = await import('@huggingface/transformers')
env.cacheDir = pastaModelos
const ext = await (pipeline as unknown as (t: string, m: string) => Promise<(x: string[], o: object) => Promise<{ tolist(): number[][] }>>)('feature-extraction', 'Xenova/multilingual-e5-small')
async function embed(textos: string[]): Promise<number[][]> {
  const out: number[][] = []
  for (let i = 0; i < textos.length; i += 16) out.push(...(await ext(textos.slice(i, i + 16), { pooling: 'mean', normalize: true })).tolist())
  return out
}
const extensoes = (c: Caso) => c.arquivos.map((a) => a.split('.').pop()?.toLowerCase() ?? '').filter((x) => x.length <= 5).join(' ')
const vp = await embed(casos.map((c) => `query: ${c.pedido.slice(0, 800)}`))
const vc = await embed(casos.map((c) => `query: ${(c.conversa || c.pedido).slice(-800)} ${extensoes(c)}`))

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0)
// centrar (tira o "ímã") pela média de todos os casos
const centra = (vs: number[][]) => {
  const m = vs[0].map((_, i) => vs.reduce((s, v) => s + v[i], 0) / vs.length)
  return vs.map((v) => { const c = v.map((x, i) => x - m[i]); const n = Math.hypot(...c) || 1; return c.map((x) => x / n) })
}
const P = centra(vp), C = centra(vc)

for (const wConv of [0, 0.5])
  for (const k of [3, 5, 10]) {
    // Previsão: votos das skills dos k vizinhos, pesados pela semelhança; "nenhuma" vota como classe.
    let h1 = 0, h3 = 0, negFala = 0, posFala = 0
    const confPos: number[] = [], confNeg: number[] = []
    for (let i = 0; i < casos.length; i++) {
      const sims = casos.map((_, j) => (j === i || (casos[i].fonte && casos[j].fonte === casos[i].fonte && process.env.SEM_MESMA_CONVERSA) ? -9 : (1 - wConv) * dot(P[i], P[j]) + wConv * dot(C[i], C[j])))
      const viz = sims.map((s, j) => [s, j] as const).sort((a, b) => b[0] - a[0]).slice(0, k)
      const votos = new Map<string, number>()
      let nenhuma = 0, total = 0
      for (const [s, j] of viz) {
        const w = Math.max(0, s)
        total += w
        if (!casos[j].skills.length) nenhuma += w
        for (const sk of casos[j].skills) votos.set(sk, (votos.get(sk) ?? 0) + w / casos[j].skills.length)
      }
      const ord = [...votos].sort((a, b) => b[1] - a[1])
      const conf = total ? (ord[0]?.[1] ?? 0) / total : 0
      const c = casos[i]
      if (c.skills.length) {
        confPos.push(conf)
        if (ord[0] && c.skills.includes(ord[0][0])) h1++
        if (ord.slice(0, 3).some(([s]) => c.skills.includes(s))) h3++
      } else confNeg.push(conf)
    }
    const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))].toFixed(2)
    // corte de confiança: fala quando a skill mais votada tem ≥ t dos votos
    const linhas = [0.3, 0.5, 0.7].map((t) => {
      const pf = confPos.filter((x) => x >= t).length, nf = confNeg.filter((x) => x >= t).length
      return `t${t}: fala em ${pf}/${pos.length} pos e ${nf}/${neg.length} neg`
    })
    void negFala; void posFala
    console.log(`conversa ${wConv} k=${k} | certa em 1º ${h1}/${pos.length} · nas 3 ${h3}/${pos.length} | conf pos p50 ${q(confPos, 0.5)} neg p50 ${q(confNeg, 0.5)} | ${linhas.join(' · ')}`)
  }

// ---- cascata: vizinhos decidem os casos claros; o Haiku (respostas já medidas em medirIA) só na dúvida ----
const arqIA = process.argv[5]
if (arqIA && existsSync(arqIA)) {
  const ia = new Map((JSON.parse(readFileSync(arqIA, 'utf8')) as Array<{ pedido: string; indicar?: string[] }>).map((r) => [r.pedido, r.indicar ?? null]))
  const K = 5, W = 0.5
  console.log(`\ncascata (k=${K}, conversa ${W}) — só os casos que o Haiku respondeu:`)
  for (const [a, b] of [[0.5, 0.6], [0.5, 0.7], [0.4, 0.7], [0.6, 0.8], [0.5, 0.8]]) {
    let n = 0, posN = 0, negN = 0, cobre = 0, negFala = 0, chamouIA = 0, calouCerto = 0, calouErrado = 0, mathFala = 0, mathCerto = 0
    for (let i = 0; i < casos.length; i++) {
      const c = casos[i]
      const respIA = ia.get(c.pedido.slice(0, 200))
      if (respIA === undefined) continue
      n++
      const sims = casos.map((_, j) => (j === i || (c.fonte && casos[j].fonte === c.fonte) ? -9 : (1 - W) * dot(P[i], P[j]) + W * dot(C[i], C[j])))
      const viz = sims.map((s, j) => [s, j] as const).sort((x, y) => y[0] - x[0]).slice(0, K)
      const votos = new Map<string, number>()
      let nenhuma = 0, total = 0
      for (const [s, j] of viz) {
        const w = Math.max(0, s)
        total += w
        if (!casos[j].skills.length) nenhuma += w
        for (const sk of casos[j].skills) votos.set(sk, (votos.get(sk) ?? 0) + w / casos[j].skills.length)
      }
      const ord = [...votos].sort((x, y) => y[1] - x[1])
      const top = total ? (ord[0]?.[1] ?? 0) / total : 0
      const nada = total ? nenhuma / total : 1
      let indicadas: string[]
      if (top >= a) { indicadas = [ord[0][0]]; mathFala++; if (c.skills.includes(ord[0][0])) mathCerto++ }
      else if (nada >= b) { indicadas = []; if (c.skills.length) calouErrado++; else calouCerto++ }
      else { indicadas = respIA ?? []; chamouIA++ }
      if (c.skills.length) { posN++; if (indicadas.some((s) => c.skills.includes(s))) cobre++ }
      else { negN++; if (indicadas.length) negFala++ }
    }
    console.log(`  a=${a} b=${b}: cobre ${cobre}/${posN} · fala à toa ${negFala}/${negN} · chama o Haiku em ${chamouIA}/${n} (${Math.round(100 * chamouIA / n)}%) · a conta indicou ${mathFala} (certas ${mathCerto}) · calou certo ${calouCerto}, calou errado ${calouErrado}`)
  }
  let cob = 0, nf = 0, pn = 0, nn = 0
  for (const c of casos) { const r = ia.get(c.pedido.slice(0, 200)); if (r === undefined) continue; if (c.skills.length) { pn++; if ((r ?? []).some((s) => c.skills.includes(s))) cob++ } else { nn++; if ((r ?? []).length) nf++ } }
  console.log(`  só o Haiku: cobre ${cob}/${pn} · fala à toa ${nf}/${nn} · chama o Haiku em 100%`)
}
