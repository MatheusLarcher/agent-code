// Mede o Skillado nos pedidos reais do Claude Code: positivos = pedidos em que o agente usou uma skill;
// negativos = pedidos com trabalho de ferramenta e nenhuma skill. Cada caso traz o pedido, o fim da
// conversa antes dele e os arquivos que o agente mexia (nada do próprio turno). Só leitura.
//
//   npx esbuild scripts/skillado/medir.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.medir.tmp.mjs
//   node scripts/skillado/.medir.tmp.mjs <pasta-skills> <pasta-modelos> <casos.json>
//
// casos.json = { pos: Caso[], neg: Caso[] }, Caso = { pedido, conversa, arquivos[], skills[] }
// (extração: varre ~/.claude/projects/**/*.jsonl; ver docs/SKILLADO.md).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { frasesQuando, montarIndice, regrasDoUsuario, textoDaFicha, type FichaSkill, type OpcoesIndice } from '../../src/main/skillado/indice'

const [pastaSkills, pastaModelos, arqCasos] = process.argv.slice(2)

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
const nomes = new Set(fichas.map((f) => f.nome))

type Caso = { pedido: string; conversa: string; arquivos: string[]; skills: string[] }
const bruto = JSON.parse(readFileSync(arqCasos, 'utf8')) as { pos: Caso[]; neg: Caso[] }
const positivos = bruto.pos.map((c) => ({ ...c, skills: c.skills.filter((s) => nomes.has(s)) })).filter((c) => c.skills.length)
const negativos = bruto.neg.map((c) => ({ ...c, skills: [] as string[] }))
const casos = [...positivos, ...negativos]

const { env, pipeline } = await import('@huggingface/transformers')
env.cacheDir = pastaModelos
const extrator = await (pipeline as unknown as (t: string, m: string) => Promise<(x: string[], o: object) => Promise<{ tolist(): number[][] }>>)('feature-extraction', 'Xenova/multilingual-e5-small')
async function embed(textos: string[]): Promise<number[][]> {
  const out: number[][] = []
  for (let i = 0; i < textos.length; i += 16) out.push(...(await extrator(textos.slice(i, i + 16), { pooling: 'mean', normalize: true })).tolist())
  return out
}
const vf = await embed(fichas.map((f) => `passage: ${textoDaFicha(f)}`))
const vetores = new Map(fichas.map((f, i) => [f.nome, vf[i]]))
const vp = await embed(casos.map((c) => `query: ${c.pedido.slice(0, 1000)}`))
const vc = await embed(casos.map((c) => `query: ${(c.conversa || c.pedido).slice(-900)}`))

console.log(`catálogo ${fichas.length} skills · positivos ${positivos.length} · negativos ${negativos.length}\n`)
console.log('pesoConversa pesoArquivos | certa em 1º · nas 3 · nas 5 · nas 10 · nas 20')
let melhor: { o: OpcoesIndice; top3: number } = { o: {}, top3: -1 }
for (const pesoConversa of [0, 0.4, 0.6, 0.8])
  for (const pesoArquivos of [0, 0.5, 1]) {
    const o = { pesoConversa, pesoArquivos }
    const indice = montarIndice(fichas, vetores, o)
    const hits = [1, 3, 5, 10, 20].map((k) =>
      positivos.filter((c, i) => indice.candidatas(c, { pedido: vp[i], conversa: vc[i] }, k).some((x) => c.skills.includes(x.nome))).length
    )
    if (hits[3] > melhor.top3) melhor = { o, top3: hits[3] }
    console.log(`${String(pesoConversa).padEnd(12)} ${String(pesoArquivos).padEnd(12)} | ${hits.map((h) => `${h}/${positivos.length}`).join(' · ')}`)
  }

// Com os melhores pesos: os sinais da 1ª candidata separam positivos de negativos?
const indice = montarIndice(fichas, vetores, melhor.o)
const res = casos.map((c, i) => ({ c, cands: indice.candidatas(c, { pedido: vp[i], conversa: vc[i] }, 5) }))
const qtl = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))]?.toFixed(4)
for (const campo of ['rrf', 'cos'] as const) {
  const p = res.filter((r) => r.c.skills.length).map((r) => r.cands[0]?.[campo] ?? 0)
  const n = res.filter((r) => !r.c.skills.length).map((r) => r.cands[0]?.[campo] ?? 0)
  console.log(`\n${campo} da 1ª: positivos p25 ${qtl(p, 0.25)} p50 ${qtl(p, 0.5)} p75 ${qtl(p, 0.75)} · negativos p25 ${qtl(n, 0.25)} p50 ${qtl(n, 0.5)} p75 ${qtl(n, 0.75)}`)
}
console.log(`\nMelhores pesos: ${JSON.stringify(melhor.o)}`)
if (process.env.DIAG)
  for (const r of res.filter((r) => r.c.skills.length).slice(0, 15))
    console.log(`\n[${r.c.skills.join(',')}] ${r.c.pedido.replace(/\s+/g, ' ').slice(0, 100)}\n   arquivos: ${r.c.arquivos.slice(-3).join(', ')}\n   → ${r.cands.slice(0, 4).map((x) => x.nome).join(', ')}`)
