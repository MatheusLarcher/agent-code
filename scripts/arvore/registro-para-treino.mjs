// Modelo destilado (CHECKLIST 2): cada mensagem em que a IA decidiu vira exemplos de treino —
// uma linha por candidata, com os 19 sinais (só números) e o rótulo = a IA escolheu (1) ou não (0).
// Saída no MESMO formato de exportar-escolha.ts, para entrar no cascata.py com --extra.
// Sem texto do pedido (o registro não guarda). A saída fica FORA do repositório.
//   node scripts/arvore/registro-para-treino.mjs [--registro <memoria-uso.jsonl>] --saida <extra.csv>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CARACTERISTICAS = ['rrf', 'razaoRrf', 'posicao', 'cosPedido', 'cosConversa', 'gapCos', 'rSemPedido', 'rLexPedido', 'rSemConversa', 'rLexConversa', 'palavrasNorm', 'temaDaConversa', 'geral', 'importancia', 'idade', 'observacao', 'temConversa', 'palavrasPedido', 'melhorCos']
const arg = (k) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : undefined)
const raiz = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.APPDATA ?? ''
const achado = existsSync(raiz) ? readdirSync(raiz).map((d) => join(raiz, d, 'agent-code-local', 'memoria-uso.jsonl')).find(existsSync) : undefined
const registro = arg('registro') ?? achado
const saida = arg('saida')
if (!registro || !existsSync(registro) || !saida) {
  console.error('uso: node scripts/arvore/registro-para-treino.mjs [--registro <memoria-uso.jsonl>] --saida <extra.csv>')
  process.exit(2)
}

const linhas = readFileSync(registro, 'utf8').split('\n').flatMap((l) => {
  try {
    return l.trim() ? [JSON.parse(l)] : []
  } catch {
    return []
  }
})
// Só decisões da IA com sinais gravados e resposta válida ("nenhuma" também ensina: tudo 0).
const exemplos = linhas.filter((l) => l.decidiu === 'ia' && Array.isArray(l.sinais) && Array.isArray(l.sonnet) && (l.sujeito ?? 'user') === 'user')
const csv = [['caso', 'memoria', ...CARACTERISTICAS, 'rotulo'].join(',')]
for (const l of exemplos) {
  for (const [id, ...f] of l.sinais) {
    if (f.length !== CARACTERISTICAS.length) continue // registro de outra versão dos sinais
    csv.push([`uso-${l.em}`, JSON.stringify(id), ...f, l.sonnet.includes(id) ? 1 : 0].join(','))
  }
}
writeFileSync(saida, csv.join('\n') + '\n')
console.log(`${exemplos.length} decisões da IA → ${csv.length - 1} exemplos em ${saida} (de ${linhas.length} linhas no registro)`)
