// Estudo do modelo do Skillado: exporta, para cada par (pedido × skill do catálogo), os sinais que a conta
// consegue calcular no app, e o rótulo (a skill foi usada no turno). O treino e a validação ficam em
// treinar.py. Vizinhos ("pedidos parecidos do histórico") nunca vêm da mesma conversa.
//
//   npx esbuild scripts/skillado/exportar.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.exportar.tmp.mjs
//   node scripts/skillado/.exportar.tmp.mjs <pasta-skills> <pasta-modelos> <casos.json> <saida.csv>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import MiniSearch from 'minisearch'
import { normalizarTermo } from '../../src/main/memoria/orquestracao/catalogo'
import { frasesQuando, regraBate, regrasDoUsuario, textoDaFicha, textoDosArquivos, type FichaSkill } from '../../src/main/skillado/indice'

const [pastaSkills, pastaModelos, arqCasos, saida] = process.argv.slice(2)

function frontmatter(md: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md)
  const out: Record<string, string> = {}
  for (const l of m?.[1].split(/\r?\n/) ?? []) {
    const kv = /^(\w+):\s*(.*)$/.exec(l)
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '')
  }
  return out
}
const regras = regrasDoUsuario([join(homedir(), '.claude', 'CLAUDE.md')].filter(existsSync).map((f) => readFileSync(f, 'utf8')))
const fichas: FichaSkill[] = readdirSync(pastaSkills, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(pastaSkills, d.name, 'SKILL.md')))
  .map((d) => {
    const md = readFileSync(join(pastaSkills, d.name, 'SKILL.md'), 'utf8')
    const descricao = frontmatter(md).description ?? ''
    return { nome: d.name, descricao, quando: frasesQuando(`${descricao}\n${md.slice(0, 4000)}`), regras: regras.get(d.name) ?? [], arquivo: '' }
  })
const nomes = fichas.map((f) => f.nome)
const S = nomes.length

type Caso = { fonte: string; pedido: string; conversa: string; arquivos: string[]; antes: string[]; skills: string[] }
const casos = (JSON.parse(readFileSync(arqCasos, 'utf8')) as Caso[]).map((c) => ({ ...c, skills: [...new Set(c.skills)].filter((s) => nomes.includes(s)) }))
const N = casos.length

// ---- sentido (e5), vetores centralizados ----
const { env, pipeline } = await import('@huggingface/transformers')
env.cacheDir = pastaModelos
const ext = await (pipeline as unknown as (t: string, m: string) => Promise<(x: string[], o: object) => Promise<{ tolist(): number[][] }>>)('feature-extraction', 'Xenova/multilingual-e5-small')
async function embed(textos: string[]): Promise<Float32Array[]> {
  const out: Float32Array[] = []
  for (let i = 0; i < textos.length; i += 32) for (const v of (await ext(textos.slice(i, i + 32), { pooling: 'mean', normalize: true })).tolist()) out.push(Float32Array.from(v))
  return out
}
function centrar(vs: Float32Array[], media?: Float32Array): { vs: Float32Array[]; media: Float32Array } {
  const d = vs[0].length
  const m = media ?? new Float32Array(d).map((_, i) => vs.reduce((s, v) => s + v[i], 0) / vs.length)
  return {
    media: m,
    vs: vs.map((v) => {
      const c = v.map((x, i) => x - m[i])
      const n = Math.hypot(...c) || 1
      return c.map((x) => x / n)
    })
  }
}
const dot = (a: Float32Array, b: Float32Array): number => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}
console.error('vetores das skills…')
const vSkill = centrar(await embed(fichas.map((f) => `passage: ${textoDaFicha(f)}`)))
console.error('vetores dos pedidos…')
const vPed = await embed(casos.map((c) => `query: ${c.pedido.slice(0, 800)}`))
const vCon = await embed(casos.map((c) => `query: ${(c.conversa || c.pedido).slice(-800)}`))
const pedS = centrar(vPed, vSkill.media).vs // contra as skills: mesma média das skills
const conS = centrar(vCon, vSkill.media).vs
const pedH = centrar(vPed).vs // entre pedidos (vizinhos): média dos pedidos
const conH = centrar(vCon).vs

// ---- palavras ----
const busca = new MiniSearch<FichaSkill & { id: string }>({
  idField: 'id',
  fields: ['nome', 'descricao', 'quando', 'regras'],
  extractField: (doc, campo) => {
    const v = (doc as unknown as Record<string, unknown>)[campo]
    return Array.isArray(v) ? v.join(' ') : String(v ?? '')
  },
  processTerm: (t) => {
    const n = normalizarTermo(t)
    return n.length < 3 ? null : n
  },
  searchOptions: { boost: { nome: 2, regras: 3, quando: 1.5 }, fuzzy: 0.2, prefix: true, combineWith: 'OR' }
})
busca.addAll(fichas.map((f) => ({ ...f, id: f.nome })))
const posLex = (t: string): Map<string, number> => (t.trim() ? new Map(busca.search(t.slice(0, 2000)).map((r, i) => [String(r.id), i + 1])) : new Map())
const rankDe = (vals: number[]): number[] => {
  const ord = vals.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0])
  const r = new Array<number>(vals.length)
  ord.forEach(([, i], k) => (r[i] = k + 1))
  return r
}

const CONTINUACAO = /^\s*(sim|ok|pode|segue|siga|continua|continue|faz|fa[cç]a|bora|isso|manda|vai|perfeito|show|beleza|certo)\b/i
const cab = [
  'caso', 'fonte', 'skill', 'rotulo',
  'knn10', 'knn5', 'knn3', 'knnRank', 'knnNenhuma10', 'knnNenhuma5', 'knnMaxSim',
  'cosP', 'rankP', 'cosC', 'rankC', 'lexP', 'lexC', 'lexA',
  'regraP', 'regraC', 'antes', 'antesQualquer',
  'palavras', 'continuacao', 'nArquivos', 'temConversa'
]
const linhas: string[] = [cab.join(',')]
console.error('vizinhos e sinais…')
const W = 0.5
for (let i = 0; i < N; i++) {
  const c = casos[i]
  // vizinhos de outras conversas
  const sims: Array<[number, number]> = []
  for (let j = 0; j < N; j++) if (casos[j].fonte !== c.fonte) sims.push([(1 - W) * dot(pedH[i], pedH[j]) + W * dot(conH[i], conH[j]), j])
  sims.sort((a, b) => b[0] - a[0])
  const votos = (k: number) => {
    const v = new Map<string, number>()
    let nenhuma = 0, total = 0
    for (const [s, j] of sims.slice(0, k)) {
      const w = Math.max(0, s)
      total += w
      if (!casos[j].skills.length) nenhuma += w
      for (const sk of casos[j].skills) v.set(sk, (v.get(sk) ?? 0) + w / casos[j].skills.length)
    }
    return { v, nenhuma: total ? nenhuma / total : 1, total: total || 1 }
  }
  const k10 = votos(10), k5 = votos(5), k3 = votos(3)
  const knnVals = nomes.map((n) => (k10.v.get(n) ?? 0) / k10.total)
  const knnRank = rankDe(knnVals)
  const cosP = nomes.map((_, s) => dot(pedS[i], vSkill.vs[s]))
  const cosC = nomes.map((_, s) => dot(conS[i], vSkill.vs[s]))
  const rP = rankDe(cosP), rC = rankDe(cosC)
  const lp = posLex(c.pedido), lc = posLex(c.conversa), la = posLex(textoDosArquivos(c.arquivos))
  const palavras = c.pedido.split(/\s+/).filter(Boolean).length
  for (let s = 0; s < S; s++) {
    const n = nomes[s]
    const f = fichas[s]
    linhas.push(
      [
        i, JSON.stringify(c.fonte), n, c.skills.includes(n) ? 1 : 0,
        knnVals[s].toFixed(4), ((k5.v.get(n) ?? 0) / k5.total).toFixed(4), ((k3.v.get(n) ?? 0) / k3.total).toFixed(4), knnRank[s],
        k10.nenhuma.toFixed(4), k5.nenhuma.toFixed(4), (sims[0]?.[0] ?? 0).toFixed(4),
        cosP[s].toFixed(4), rP[s], cosC[s].toFixed(4), rC[s], lp.get(n) ?? 99, lc.get(n) ?? 99, la.get(n) ?? 99,
        f.regras.some((r) => regraBate(r, c.pedido)) ? 1 : 0, f.regras.some((r) => regraBate(r, c.conversa)) ? 1 : 0,
        c.antes.includes(n) ? 1 : 0, c.antes.length ? 1 : 0,
        palavras, CONTINUACAO.test(c.pedido) ? 1 : 0, c.arquivos.length, c.conversa.trim() ? 1 : 0
      ].join(',')
    )
  }
  if (i % 300 === 0) console.error(`${i}/${N}`)
}
writeFileSync(saida, linhas.join('\n'))
console.error(`pronto: ${N} pedidos × ${S} skills = ${N * S} linhas`)
