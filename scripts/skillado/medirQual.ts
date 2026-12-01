// "Qual skill?" (dado que o pedido usou uma): vizinhos só entre os pedidos COM skill de outras conversas.
// Mede se o histórico acerta a skill — para virar dica ao modelo ("pedidos parecidos usaram…").
//
//   npx esbuild scripts/skillado/medirQual.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.qual.tmp.mjs
//   node scripts/skillado/.qual.tmp.mjs <pasta-skills> <pasta-modelos> <casos.json>
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [pastaSkills, pastaModelos, arqCasos] = process.argv.slice(2)
const nomes = new Set(readdirSync(pastaSkills, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(pastaSkills, d.name, 'SKILL.md'))).map((d) => d.name))
type Caso = { fonte: string; pedido: string; conversa: string; antes: string[]; skills: string[] }
const pos = (JSON.parse(readFileSync(arqCasos, 'utf8')) as Caso[]).map((c) => ({ ...c, skills: [...new Set(c.skills.filter((s) => nomes.has(s)))] })).filter((c) => c.skills.length)

const { env, pipeline } = await import('@huggingface/transformers')
env.cacheDir = pastaModelos
const ext = await (pipeline as unknown as (t: string, m: string) => Promise<(x: string[], o: object) => Promise<{ tolist(): number[][] }>>)('feature-extraction', 'Xenova/multilingual-e5-small')
const embed = async (ts: string[]) => (await ext(ts, { pooling: 'mean', normalize: true })).tolist()
const vp = await embed(pos.map((c) => `query: ${c.pedido.slice(0, 800)}`))
const vc = await embed(pos.map((c) => `query: ${(c.conversa || c.pedido).slice(-800)}`))
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0)
// frequência de cada skill (o "palpite sem olhar": a mais usada)
const freq = new Map<string, number>()
for (const c of pos) for (const s of c.skills) freq.set(s, (freq.get(s) ?? 0) + 1)
const maisUsada = [...freq].sort((a, b) => b[1] - a[1]).map(([s]) => s)

for (const W of [0, 0.5]) for (const k of [3, 5, 10]) {
  let h1 = 0, h3 = 0, base1 = 0, base3 = 0, antes1 = 0
  pos.forEach((c, i) => {
    const viz = pos.map((d, j) => [d.fonte === c.fonte ? -9 : (1 - W) * dot(vp[i], vp[j]) + W * dot(vc[i], vc[j]), j] as const).sort((a, b) => b[0] - a[0]).slice(0, k)
    const v = new Map<string, number>()
    for (const [s, j] of viz) for (const sk of pos[j].skills) v.set(sk, (v.get(sk) ?? 0) + Math.max(0, s) / pos[j].skills.length)
    const ord = [...v].sort((a, b) => b[1] - a[1]).map(([s]) => s)
    if (c.skills.includes(ord[0])) h1++
    if (ord.slice(0, 3).some((s) => c.skills.includes(s))) h3++
    const base = maisUsada.filter((s) => s !== undefined)
    if (c.skills.includes(base[0])) base1++
    if (base.slice(0, 3).some((s) => c.skills.includes(s))) base3++
    if (c.antes.some((s) => c.skills.includes(s))) antes1++
  })
  console.log(`conversa ${W} k=${k}: vizinhos certa em 1º ${h1}/${pos.length} · nas 3 ${h3} | "a mais usada" em 1º ${base1} · nas 3 ${base3} | já usada na conversa repete: ${antes1}`)
}
