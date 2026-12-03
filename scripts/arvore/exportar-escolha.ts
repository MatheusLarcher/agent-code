// Base de treino do modelo de escolha (P63): para cada pedido conferido, as 8 candidatas com as
// características que o APP calcula (escolhaModelo.ts — mesma função) e o rótulo. 0 tokens.
// A saída fica FORA do repositório (pedidos e caminhos reais).
//   npx esbuild scripts/arvore/exportar-escolha.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.escolha.tmp.mjs
//   node scripts/arvore/.escolha.tmp.mjs --pasta <memorias> --casos <casos.json> --conversas <conversas.json> --saida <base.csv> [--cache-vetores <pasta>] [--n 30] [--modelo Xenova/multilingual-e5-small@q8]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CARACTERISTICAS_ESCOLHA, candidatasComSinais, ESCOLHA_NOVA_CANDIDATAS, ESCOLHA_NOVA_SENTIDO } from '../../src/main/memoria/orquestracao/escolhaModelo'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'

const arg = (k: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  if (i < 0) throw new Error(`falta --${k}`)
  return process.argv[i + 1]
}
const casos: Array<{ id: string; pedido: string }> = JSON.parse(readFileSync(resolve(arg('casos')), 'utf8')).casos
const conversas: Record<string, string> = JSON.parse(readFileSync(resolve(arg('conversas')), 'utf8'))
const n = process.argv.includes('--n') ? Number(arg('n')) : ESCOLHA_NOVA_CANDIDATAS
const cacheDir = process.argv.includes('--cache-vetores') ? resolve(arg('cache-vetores')) : undefined
const modelo = process.argv.includes('--modelo') ? arg('modelo') : ESCOLHA_NOVA_SENTIDO
const { ctx } = await prepararBusca(resolve(arg('pasta')), { modelo, cacheDir })
const linhas = [['caso', 'memoria', ...CARACTERISTICAS_ESCOLHA].join(',')]
for (const c of casos) {
  // O app manda até 2.500 caracteres da conversa (conversation(2_500)).
  for (const x of await candidatasComSinais(c.pedido, (conversas[c.id] ?? '').slice(-2500), ctx, n))
    linhas.push([c.id, JSON.stringify(x.ficha.id), ...CARACTERISTICAS_ESCOLHA.map((k) => Number(x.f[k].toFixed(6)))].join(','))
}
writeFileSync(resolve(arg('saida')), linhas.join('\n') + '\n')
console.log(`${casos.length} pedidos, ${linhas.length - 1} candidatas`)
