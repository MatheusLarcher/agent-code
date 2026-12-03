// Mede o roteador do Skillado (modelo pequeno com o catálogo inteiro) nos pedidos reais. Mesmos casos
// de medir.ts. Gasta tokens do plano: 83 positivos + 100 negativos ≈ 180 chamadas curtas.
//
//   npx esbuild scripts/skillado/medirIA.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/skillado/.medirIA.tmp.mjs
//   node scripts/skillado/.medirIA.tmp.mjs <pasta-skills> <casos.json> [modelo] [n-negativos]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { frasesQuando, regrasDoUsuario, type FichaSkill } from '../../src/main/skillado/indice'
import { lerDecisao, promptPedido, promptSistema, SKILLADO_MODELO, type DecisaoSkillado } from '../../src/main/skillado/roteador'

const [pastaSkills, arqCasos, modelo = SKILLADO_MODELO, nNeg = '100'] = process.argv.slice(2)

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
const sistema = promptSistema(fichas)

type Caso = { pedido: string; conversa: string; arquivos: string[]; skills: string[] }
const bruto = JSON.parse(readFileSync(arqCasos, 'utf8')) as { pos: Caso[]; neg: Caso[] }
const positivos = bruto.pos.map((c) => ({ ...c, skills: c.skills.filter((s) => nomes.has(s)) })).filter((c) => c.skills.length)
const passo = Math.max(1, Math.floor(bruto.neg.length / Number(nNeg)))
const negativos = bruto.neg.filter((_, i) => i % passo === 0).slice(0, Number(nNeg)).map((c) => ({ ...c, skills: [] as string[] }))
const casos = [...positivos, ...negativos]

async function perguntar(c: Caso): Promise<{ d: DecisaoSkillado | null; ms: number; tokens: number }> {
  const t0 = Date.now()
  let texto = ''
  let tokens = 0
  for await (const m of query({
    prompt: promptPedido(c),
    options: { model: modelo, systemPrompt: sistema, thinking: { type: 'disabled' }, tools: [], maxTurns: 1, persistSession: false, settingSources: [], settings: { autoMemoryEnabled: false }, permissionMode: 'bypassPermissions' }
  })) {
    const msg = m as { type?: string; usage?: Record<string, number>; message?: { content?: Array<{ type: string; text?: string }> } }
    if (msg.type === 'assistant') for (const b of msg.message?.content ?? []) if (b.type === 'text') texto += b.text ?? ''
    if (msg.type === 'result' && msg.usage) tokens = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].reduce((s, k) => s + (msg.usage![k] ?? 0), 0)
  }
  return { d: lerDecisao(texto, nomes), ms: Date.now() - t0, tokens }
}

const res: Array<{ c: Caso; d: DecisaoSkillado | null; ms: number; tokens: number }> = []
let i = 0
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (i < casos.length) {
      const c = casos[i++]
      res.push({ c, ...(await perguntar(c).catch(() => ({ d: null, ms: 0, tokens: 0 }))) })
      if (res.length % 20 === 0) console.error(`${res.length}/${casos.length}`)
    }
  })
)

const pos = res.filter((r) => r.c.skills.length)
const neg = res.filter((r) => !r.c.skills.length)
const cobre = pos.filter((r) => r.d?.indicar.some((n) => r.c.skills.includes(n))).length
const indicadas = pos.reduce((s, r) => s + (r.d?.indicar.length ?? 0), 0)
const certasInd = pos.reduce((s, r) => s + (r.d?.indicar.filter((n) => r.c.skills.includes(n)).length ?? 0), 0)
const carCerto = pos.filter((r) => r.d?.carregar && r.c.skills.includes(r.d.carregar)).length
const carErrado = pos.filter((r) => r.d?.carregar && !r.c.skills.includes(r.d.carregar)).length
const negFala = neg.filter((r) => r.d?.indicar.length).length
const negCarrega = neg.filter((r) => r.d?.carregar).length
const invalidas = res.filter((r) => !r.d).length
const qtl = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))] ?? 0
const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`
console.log(`modelo ${modelo} · catálogo ${fichas.length} · positivos ${pos.length} · negativos ${neg.length} · respostas inválidas ${invalidas}`)
console.log(`Indicar: cobre a skill usada em ${cobre}/${pos.length} (${pct(cobre, pos.length)}) · precisão ${pct(certasInd, indicadas)} (${certasInd}/${indicadas}) · indica algo em ${negFala}/${neg.length} negativos (${pct(negFala, neg.length)})`)
console.log(`Carregar: certo ${carCerto} · errado ${carErrado} (positivos) · em negativos ${negCarrega}`)
console.log(`Tempo: mediana ${qtl(res.map((r) => r.ms), 0.5)} ms · p90 ${qtl(res.map((r) => r.ms), 0.9)} ms · tokens por chamada mediana ${qtl(res.map((r) => r.tokens), 0.5)}`)
writeFileSync(arqCasos.replace(/\.json$/, `-ia-${modelo}.json`), JSON.stringify(res.map((r) => ({ pedido: r.c.pedido.slice(0, 200), usadas: r.c.skills, ...r.d, ms: r.ms })), null, 1))
