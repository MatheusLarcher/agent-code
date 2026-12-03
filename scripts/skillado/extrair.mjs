// Gabarito do Skillado tirado do uso real: varre as conversas do Claude Code deste PC
// (~/.claude/projects/**/*.jsonl, sem as de subagentes) e, para cada pedido do usuário, guarda:
// o pedido, o fim da conversa antes dele, os arquivos que o agente mexia, as skills já usadas antes
// na mesma conversa e as skills usadas NO turno (o rótulo). Nada do próprio turno entra no contexto.
// Só leitura; a saída fica fora do repositório (tem texto de conversas).
//
//   node scripts/skillado/extrair.mjs <saida.json>
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const base = join(homedir(), '.claude', 'projects')
const arquivos = []
const andar = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n)
    if (statSync(p).isDirectory()) andar(p)
    else if (n.endsWith('.jsonl') && !p.includes('subagents')) arquivos.push(p)
  }
}
andar(base)

const textoDoUsuario = (c) =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : ''
const ehPedidoReal = (t) =>
  t && !t.startsWith('<') && !t.startsWith('[Request interrupted') && !t.includes('This session is being continued')

const casos = []
for (const f of arquivos) {
  const fonte = f.slice(base.length + 1)
  let atual = null
  const anteriores = []
  let ultimaResposta = ''
  const caminhos = []
  const usadasAntes = new Set()
  const fecha = () => {
    if (atual && atual.ferramentas > 0) casos.push(atual)
    if (atual) for (const s of atual.skills) usadasAntes.add(s)
    atual = null
  }
  for (const linha of readFileSync(f, 'utf8').split('\n')) {
    if (!linha) continue
    let e
    try {
      e = JSON.parse(linha)
    } catch {
      continue
    }
    const c = e.message?.content
    if (e.type === 'user' && !e.isMeta) {
      const t = textoDoUsuario(c)
      if (!ehPedidoReal(t)) continue
      fecha()
      atual = {
        fonte,
        pedido: t.slice(0, 1500),
        conversa: [...anteriores.slice(-2), ultimaResposta].join('\n').slice(-900),
        arquivos: caminhos.slice(-8),
        antes: [...usadasAntes],
        skills: [],
        ferramentas: 0
      }
      anteriores.push(t.slice(0, 400))
    } else if (e.type === 'assistant' && Array.isArray(c)) {
      const txt = c.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
      if (txt) ultimaResposta = txt.slice(-600)
      for (const b of c) {
        if (b.type !== 'tool_use') continue
        if (atual) atual.ferramentas++
        if (b.name === 'Skill' && atual) atual.skills.push(String(b.input?.skill ?? '').split(':').pop())
        const fp = b.input?.file_path ?? b.input?.path ?? b.input?.notebook_path
        if (typeof fp === 'string') {
          caminhos.push(fp.split(/[\\/]/).slice(-2).join('/'))
          if (caminhos.length > 20) caminhos.shift()
        }
      }
    }
  }
  fecha()
}
const pos = casos.filter((c) => c.skills.length).length
writeFileSync(process.argv[2], JSON.stringify(casos))
console.log(`${arquivos.length} conversas · ${casos.length} pedidos com trabalho · ${pos} com skill (${((100 * pos) / casos.length).toFixed(1)}%)`)
