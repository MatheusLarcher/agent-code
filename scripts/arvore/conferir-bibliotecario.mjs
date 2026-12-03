// Juiz da passada do bibliotecário (D54): compara a fotografia das memórias ANTES com a pasta
// DEPOIS e confere regras objetivas — não "parece certo".
//   1. nenhuma memória sumiu (aposentada vai para .retired, com o motivo no relatório);
//   2. o TEXTO de nenhuma mudou (só o cabeçalho); junção só acrescenta no fim;
//   3. datas do cabeçalho são datas válidas e não estão no futuro;
//   4. nada no cabeçalho novo parece senha/token.
// Também lista uma amostra dos gatilhos gravados, para o Erick olhar o "jeito de pedir".
//
//   node scripts/arvore/conferir-bibliotecario.mjs --antes <fotografia> --depois <pasta de memórias> [--amostra 10]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const arg = (k, def) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : def
}
const antes = arg('antes')
const depois = arg('depois')
const amostra = Number(arg('amostra', '10'))
if (!antes || !depois) throw new Error('use --antes e --depois')

const listar = (dir) => {
  const out = []
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      const p = join(d, e.name)
      if (e.isDirectory()) andar(p)
      else if (e.name.endsWith('.md') && e.name !== 'MEMORY.md') out.push(relative(dir, p).replace(/\\/g, '/'))
    }
  }
  andar(dir)
  return out
}
const FRONT = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/
const partes = (t) => {
  const m = FRONT.exec(t)
  return m ? { front: m[1], corpo: t.slice(m[0].length).replace(/\r\n/g, '\n').trim() } : { front: '', corpo: t.replace(/\r\n/g, '\n').trim() }
}
const SEGREDO = /(gh[opsu]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9-]{20,}|GOCSPX-|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|senha\s*[:=]\s*\S{6,}|password\s*[:=]\s*\S{6,})/i

const a = new Set(listar(antes))
const d = new Set(listar(depois))
const sumiram = [...a].filter((p) => !d.has(p) && !existsSync(join(depois, '.retired', p)))
const aposentadas = [...a].filter((p) => !d.has(p) && existsSync(join(depois, '.retired', p)))
const textoMudou = []
const cabecalhoMudou = []
const datasRuins = []
const suspeitas = []
const gatilhos = []
const hoje = Date.now() + 86_400_000
for (const p of a) {
  if (!d.has(p)) continue
  const x = partes(readFileSync(join(antes, p), 'utf8'))
  const y = partes(readFileSync(join(depois, p), 'utf8'))
  if (y.corpo !== x.corpo && !y.corpo.startsWith(x.corpo)) textoMudou.push(p)
  if (y.front === x.front) continue
  cabecalhoMudou.push(p)
  for (const campo of ['criada', 'modificada']) {
    const v = new RegExp(`^${campo}:\\s*(.+)$`, 'm').exec(y.front)?.[1]?.trim()
    if (v && (!Number.isFinite(Date.parse(v)) || Date.parse(v) > hoje)) datasRuins.push(`${p} (${campo}: ${v})`)
  }
  const novo = y.front.split('\n').filter((l) => !x.front.includes(l)).join('\n')
  if (SEGREDO.test(novo)) suspeitas.push(p)
  const g = /^gatilhos:\s*\n((?:\s+-.*\n?)+)/m.exec(y.front)?.[1]
  if (g && !/^gatilhos:/m.test(x.front)) gatilhos.push({ p, g: g.split('\n').map((l) => l.replace(/^\s*-\s*/, '').replace(/^"|"$/g, '')).filter(Boolean) })
}
const ok = (n) => (n === 0 ? '✅' : '❌')
console.log(`# Conferência do bibliotecário\n`)
console.log(`Antes: ${a.size} memórias · depois: ${d.size} · cabeçalhos alterados: ${cabecalhoMudou.length} · aposentadas: ${aposentadas.length}\n`)
console.log(`${ok(sumiram.length)} 1. Nenhuma memória sumiu${sumiram.length ? `: ${sumiram.join(', ')}` : ''}`)
console.log(`${ok(textoMudou.length)} 2. Texto de nenhuma memória mudou${textoMudou.length ? `: ${textoMudou.join(', ')}` : ''}`)
console.log(`${ok(datasRuins.length)} 3. Datas válidas e não futuras${datasRuins.length ? `: ${datasRuins.join('; ')}` : ''}`)
console.log(`${ok(suspeitas.length)} 4. Nada parecido com senha/token nos cabeçalhos novos${suspeitas.length ? `: ${suspeitas.join(', ')}` : ''}`)
if (aposentadas.length) console.log(`\nAposentadas (repetidas, guardadas em .retired): ${aposentadas.join(', ')}`)
console.log(`\n## Amostra de gatilhos gravados (${Math.min(amostra, gatilhos.length)} de ${gatilhos.length}) — está no seu jeito de pedir?\n`)
for (const { p, g } of gatilhos.slice(0, amostra)) console.log(`- **${p}**: ${g.join(' · ')}`)
process.exit(sumiram.length + textoMudou.length + datasRuins.length + suspeitas.length === 0 ? 0 : 1)
