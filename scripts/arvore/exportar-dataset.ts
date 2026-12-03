// Base de treino da árvore de decisão (P39, peça 8): para cada pedido com gabarito, as candidatas
// que a busca levanta (sem corte) com as características (src/main/memoria/orquestracao/arvore.ts)
// e o rótulo "deveria entrar?" (esperada, membro de um grupo "umaDe" ou aceitável = 1).
// Sem IA: 0 tokens. A saída fica FORA do repositório (tem caminhos e pedidos reais).
//
//   npx esbuild scripts/arvore/exportar-dataset.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.exportar.tmp.mjs
//   node scripts/arvore/.exportar.tmp.mjs --acervo 592 --pasta <memorias> --casos <casos.json> --saida <base.csv> [--cache-vetores <pasta>] [--modo-tema peso]
//   (rode uma vez por acervo, mesmo --saida: as linhas são acrescentadas)
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { lerCasos } from '../medicoes/avaliar-escolha-memorias-metricas'
import { CARACTERISTICAS, candidatasComCaracteristicas } from '../../src/main/memoria/orquestracao/arvore'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { PASTAS_GENERICAS } from '../../src/main/memoria/orquestracao/bibliotecario'

const arg = (k: string, def?: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  const v = i >= 0 ? process.argv[i + 1] : def
  if (v === undefined) throw new Error(`falta --${k}`)
  return v
}
const acervo = arg('acervo')
const pasta = resolve(arg('pasta'))
const casos = lerCasos(JSON.parse(readFileSync(resolve(arg('casos')), 'utf8').replace(/^﻿/, '')))
const saida = resolve(arg('saida'))
const cacheDir = process.argv.includes('--cache-vetores') ? resolve(arg('cache-vetores')) : undefined

const prep = await prepararBusca(pasta, { cacheDir, bibliotecario: { pastasGenericas: PASTAS_GENERICAS } })
if (!existsSync(saida)) appendFileSync(saida, ['acervo', 'caso', 'memoria', 'rotulo', ...CARACTERISTICAS].join(',') + '\n')
let linhas = 0
let positivas = 0
let faltaram = 0
for (const c of casos) {
  const certas = new Set<string>([...c.aceitaveis])
  for (const e of c.esperadas) for (const p of typeof e === 'string' ? [e] : e.umaDe) certas.add(p)
  const { candidatas } = await candidatasComCaracteristicas(c.pedido, prep.ctx, { tema: null }, c.conversa)
  const vistas = new Set(candidatas.map((x) => x.id))
  faltaram += [...certas].filter((p) => !vistas.has(p)).length
  for (const x of candidatas) {
    const rotulo = certas.has(x.id) ? 1 : 0
    positivas += rotulo
    linhas++
    const csv = (s: string): string => `"${s.replace(/"/g, '""')}"`
    appendFileSync(saida, [csv(acervo), csv(c.id), csv(x.id), rotulo, ...CARACTERISTICAS.map((k) => Number(x.f[k].toFixed(5)))].join(',') + '\n')
  }
}
console.log(`${acervo}: ${casos.length} pedidos, ${linhas} candidatas (${positivas} certas); certas que a busca nem levantou: ${faltaram}`)
