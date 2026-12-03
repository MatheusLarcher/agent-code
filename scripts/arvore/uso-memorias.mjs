// Resumo do registro de uso da escolha de memórias (P42/P63): o que o Sonnet decidiu × o que o
// modelo em observação teria feito, e os casos em que discordam (para o Erick conferir — o
// horário acha a mensagem na conversa). Lê só o arquivo local; não manda nada a lugar nenhum.
//   node scripts/arvore/uso-memorias.mjs [arquivo]   (padrão: o do app neste Mac)
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Cada variante do app (principal, Homol, dev) tem a sua pasta: pega a que tiver registro.
const raiz = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.APPDATA ?? ''
const achados = existsSync(raiz) ? readdirSync(raiz).map((d) => join(raiz, d, 'agent-code-local', 'memoria-uso.jsonl')).filter(existsSync) : []
if (!process.argv[2] && achados.length > 1) console.log(`registros: ${achados.join(' · ')} (lendo o 1º; passe o caminho para outro)`)
const arq = process.argv[2] ?? achados[0] ?? join(raiz, '<app>', 'agent-code-local', 'memoria-uso.jsonl')
if (!existsSync(arq)) {
  console.log(`sem registro ainda: ${arq}`)
  process.exit(0)
}
const linhas = readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '—')
const igual = (a, b) => a.length === b.length && a.every((x) => b.includes(x))
const comModelo = linhas.filter((l) => l.modelo && l.sonnet)
const tipos = { vai: 0, nenhuma: 0, duvida: 0 }
const discordam = []
for (const l of comModelo) {
  tipos[l.modelo.decisao]++
  if (l.modelo.decisao !== 'duvida' && !igual(l.modelo.ids, l.sonnet)) discordam.push(l)
}
const decidiria = tipos.vai + tipos.nenhuma
const ms = linhas.map((l) => l.msBusca).sort((a, b) => a - b)
console.log(`${linhas.length} mensagens · Sonnet falhou em ${linhas.filter((l) => !l.sonnet).length} · busca: mediana ${ms[ms.length >> 1] ?? '—'} ms`)
console.log(`Sonnet mandou nenhuma em ${pct(linhas.filter((l) => l.sonnet && !l.sonnet.length).length, linhas.length)} · tiradas por contradição: ${linhas.reduce((s, l) => s + (l.tiradasPorContradicao?.length ?? 0), 0)}`)
console.log(`modelo (${comModelo[0]?.modelo.versao ?? '—'}): decidiria sozinho ${pct(decidiria, comModelo.length)} (vai ${tipos.vai}, nenhuma ${tipos.nenhuma}) · dúvida ${tipos.duvida}`)
console.log(`  quando decidiria, concorda com o Sonnet em ${pct(decidiria - discordam.length, decidiria)}`)
if (discordam.length) {
  console.log(`\nDiscordâncias (confira na conversa pelo horário):`)
  for (const l of discordam.slice(-30)) console.log(`- ${l.em} · modelo: ${l.modelo.decisao} ${JSON.stringify(l.modelo.ids)} · Sonnet: ${JSON.stringify(l.sonnet)}`)
}
