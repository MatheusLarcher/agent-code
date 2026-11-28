// Calibra a regra de corte da busca sem IA (D60) sobre as candidatas exportadas
// (exportar-candidatas.ts): peso sentido × palavras, piso para "nenhuma", distância máxima
// para a melhor e teto de memórias — e, com --momentos, um teto e um piso por momento do pedido.
// Nota = F1 do conjunto enviado (pontuar, sem juiz: toda extra conta como erro). 0 tokens.
//
//   npx esbuild scripts/arvore/calibrar-corte.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.corte.tmp.mjs
//   node scripts/arvore/.corte.tmp.mjs --treino a.json[,b.json] --teste c.json[,d.json] [--momentos]
import { readFileSync } from 'node:fs'
import { membros, pontuar, semConceitosSempre, type Esperado } from '../medicoes/avaliar-escolha-memorias-metricas'

interface Cand { id: string; cos: number; rSem: number; rLex: number | null; notaLex: number }
interface CasoC { id: string; pedido: string; conversa: string | null; esperadas: Esperado[]; aceitaveis: string[]; candidatas: Cand[]; acervo: string }
interface Regra { w: number; piso: number; gap: number; n: number; exigeLex: boolean }

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
function ler(lista: string): CasoC[] {
  return lista.split(',').flatMap((f) => {
    const d = JSON.parse(readFileSync(f, 'utf8'))
    const sempre = new Set<string>(d.sempre)
    return d.casos.map((c: CasoC) => ({ ...c, acervo: d.acervo, esperadas: semConceitosSempre(c.esperadas, sempre) }))
  })
}

// ---- momento do pedido, por regra (sem IA) ----
export const MOMENTOS = ['conversando', 'duvida', 'decidindo', 'requisitos', 'codando', 'testes', 'producao'] as const
export type Momento = (typeof MOMENTOS)[number]
const sem = (t: string): string => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export function momentoDe(pedido: string): Momento {
  const t = sem(pedido)
  if (/\b(deploy|publica|produca|subir? (pro|para o) ar|release|commit|push|merge|pr\b|pull request|instalador|versao nova)/.test(t)) return 'producao'
  if (/\b(testa|teste|testes|roda(r)? os testes|vitest|jest|typecheck|confere se|verifica se|valida)/.test(t)) return 'testes'
  if (/\b(decid|qual (e )?melhor|vale a pena|devo|deveria|escolh|prefere|compar|aprovo|ou (o|a)\b)/.test(t)) return 'decidindo'
  if (/\b(quero que|precisa(mos)? (de|ter)|requisit|funcionalidade|tela de|deve ter|planej|escopo)/.test(t)) return 'requisitos'
  if (/\b(cria|crie|corrig|conserta|arruma|implementa|refator|adiciona|remove|muda|altera|faz|faca|coloca|ajusta|bug|erro|nao funciona|quebrou)/.test(t)) return 'codando'
  if (/\?|\b(como|porque|por que|o que|qual|quais|quando|onde|explica|entend)/.test(t)) return 'duvida'
  return 'conversando'
}

// ---- a regra ----
const K = 10
function escolher(c: CasoC, r: Regra): string[] {
  if (!c.candidatas.length) return []
  const nota = (x: Cand): number => r.w / (K + x.rSem) + (x.rLex ? (1 - r.w) / (K + x.rLex) : 0)
  const ordem = [...c.candidatas].sort((a, b) => nota(b) - nota(a))
  const topo = Math.max(...c.candidatas.map((x) => x.cos))
  if (topo < r.piso) return []
  return ordem.filter((x) => x.cos >= r.piso && x.cos >= topo - r.gap && (!r.exigeLex || x.rLex !== null)).slice(0, r.n).map((x) => x.id)
}
const notaMedia = (casos: CasoC[], regra: (c: CasoC) => Regra): number =>
  casos.reduce((s, c) => s + pontuar(escolher(c, regra(c)), c.esperadas, c.aceitaveis).nota, 0) / Math.max(1, casos.length)

const GRADE: Regra[] = []
for (const w of [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1])
  for (const piso of [0, 0.83, 0.84, 0.85, 0.855, 0.86, 0.865, 0.87, 0.875, 0.88, 0.89])
    for (const gap of [0.005, 0.01, 0.015, 0.02, 0.03, 0.05, 1])
      for (const n of [1, 2, 3, 4, 5, 6, 8])
        for (const exigeLex of [false, true]) GRADE.push({ w, piso, gap, n, exigeLex })

function melhor(casos: CasoC[]): { r: Regra; nota: number } {
  let best = { r: GRADE[0], nota: -1 }
  for (const r of GRADE) {
    const nota = notaMedia(casos, () => r)
    if (nota > best.nota) best = { r, nota }
  }
  return best
}

const treino = ler(arg('treino')!)
const teste = arg('teste') ? ler(arg('teste')!) : []
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`
const fmt = (r: Regra): string => `peso sentido ${r.w} · piso ${r.piso} · distância ${r.gap} · até ${r.n}${r.exigeLex ? ' · exige palavra' : ''}`
const porAcervo = (casos: CasoC[], f: (c: CasoC) => Regra): string =>
  [...new Set(casos.map((c) => c.acervo))].map((a) => `${a} ${pct(notaMedia(casos.filter((c) => c.acervo === a), f))}`).join(' · ')

console.log(`treino: ${porAcervo(treino, () => GRADE[0]).replace(/ [\d.]+%/g, '')} (${treino.length} pedidos)`)
console.log(`referências — nunca manda nada: ${porAcervo([...treino, ...teste], () => ({ w: 0.5, piso: 9, gap: 0, n: 0, exigeLex: false }))}`)
console.log(`              sempre as 3 primeiras (50/50): ${porAcervo([...treino, ...teste], () => ({ w: 0.5, piso: 0, gap: 1, n: 3, exigeLex: false }))}`)
const b = melhor(treino)
console.log(`\nmelhor regra única no treino: ${fmt(b.r)}`)
console.log(`  treino: ${porAcervo(treino, () => b.r)}`)
if (teste.length) console.log(`  teste (nunca visto): ${porAcervo(teste, () => b.r)}`)

if (process.argv.includes('--momentos')) {
  // Validação honesta com poucos pedidos: deixa um de fora, calibra nos outros, mede nele.
  const todos = [...treino, ...teste]
  const cont = new Map<Momento, number>()
  for (const c of todos) cont.set(momentoDe(c.pedido), (cont.get(momentoDe(c.pedido)) ?? 0) + 1)
  console.log(`\nmomentos (regra): ${[...cont].map(([m, n]) => `${m} ${n}`).join(' · ')}`)
  const calibrar = (casos: CasoC[]): Map<Momento, Regra> => {
    const geral = melhor(casos).r
    const out = new Map<Momento, Regra>()
    for (const m of MOMENTOS) {
      const doM = casos.filter((c) => momentoDe(c.pedido) === m)
      if (doM.length < 4) { out.set(m, geral); continue } // poucos casos: usa a regra geral
      let best = { r: geral, nota: notaMedia(doM, () => geral) }
      for (const piso of [0, 0.84, 0.85, 0.86, 0.87, 0.88, 0.89, 9])
        for (const n of [1, 2, 3, 4, 5, 6]) {
          const r = { ...geral, piso, n }
          const nota = notaMedia(doM, () => r)
          if (nota > best.nota + 0.01) best = { r, nota }
        }
      out.set(m, best.r)
    }
    return out
  }
  let somaUnica = 0
  let somaMomento = 0
  for (let i = 0; i < todos.length; i++) {
    const resto = todos.filter((_, j) => j !== i)
    const c = todos[i]
    somaUnica += pontuar(escolher(c, melhor(resto).r), c.esperadas, c.aceitaveis).nota
    somaMomento += pontuar(escolher(c, calibrar(resto).get(momentoDe(c.pedido))!), c.esperadas, c.aceitaveis).nota
  }
  console.log(`deixando um de fora (${todos.length} pedidos): regra única ${pct(somaUnica / todos.length)} · por momento ${pct(somaMomento / todos.length)}`)
  const final = calibrar(todos)
  for (const m of MOMENTOS) console.log(`  ${m}: ${fmt(final.get(m)!)}`)
}
