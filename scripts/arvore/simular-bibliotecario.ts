// Roda o bibliotecário de verdade (planejarPassada + aplicarPassada, o mesmo código do app) numa
// CÓPIA de um acervo, passada atrás de passada, sem o relógio de 1 h. O serviço de memória é
// trocado por um de arquivos (CAS por revisão; aposentar = mover para .retired/). Nada vai para
// o banco do app. Depois: o juiz (conferir-bibliotecario.mjs) e, com --verdade, a nota contra a
// resposta certa do gerador do acervo caótico (verdade.json).
//
//   npx esbuild scripts/arvore/simular-bibliotecario.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.simular.tmp.mjs
//   node scripts/arvore/.simular.tmp.mjs --acervo <pasta com memorias/> --saida <pasta> [--verdade <verdade.json>]
//        [--passadas 10] [--passadas-ia 0] [--lote 10] [--modelo claude-sonnet-5-5]
//
// --passadas-ia N: depois das passadas sem IA, N passadas com IA (gatilhos), um lote cada,
// pelo `claude -p` (login do usuário; custa tokens — avisar antes).
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  PASTAS_GENERICAS,
  aplicarPassada,
  planejarPassada,
  relatorioMarkdown,
  type EntradaBibliotecario,
  type MudancaPassada,
  type PerguntarIA
} from '../../src/main/memoria/orquestracao/bibliotecario'
import { OPCOES_BIBLIOTECARIO_APP, prepararParaBibliotecario } from '../../src/main/memoria/orquestracao/preparar'
import { disposeMemoryFileCache } from '../../src/main/memory/memoryFileCache'
import { sanitizeProposal } from '../../src/main/memory/memorySecrets'
import type { MemoryProposeInput } from '../../src/main/memory/memoryModel'
import { listMemoryFiles } from '../../src/main/memoryIndex'

const arg = (k: string, def?: string): string | undefined => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : def
}
const acervo = resolve(arg('acervo') ?? '')
const saida = resolve(arg('saida') ?? '')
if (!arg('acervo') || !arg('saida')) throw new Error('use --acervo e --saida')
const verdadePath = arg('verdade')
const passadas = Number(arg('passadas', '10'))
const passadasIA = Number(arg('passadas-ia', '0'))
const lote = Number(arg('lote', '10'))
const modelo = arg('modelo', 'claude-sonnet-5-5')!

const antes = join(saida, 'antes')
const depois = join(saida, 'depois')
rmSync(saida, { recursive: true, force: true })
mkdirSync(saida, { recursive: true })
cpSync(join(acervo, 'memorias'), antes, { recursive: true })
cpSync(join(acervo, 'memorias'), depois, { recursive: true })

interface Verdade {
  caminho: string
  tema: string
  onde: string
  dataTipo: string
  quando: string
  fato: string | null
  papel: string | null
}
const verdade: Verdade[] = verdadePath ? JSON.parse(readFileSync(resolve(verdadePath), 'utf8')).memorias : []
const vPor = new Map(verdade.map((v) => [v.caminho, v]))

// Data do arquivo = a data de verdade da memória (como num acervo real, onde o arquivo tem idade).
for (const v of verdade) {
  const t = Date.parse(`${v.quando}T12:00:00Z`) / 1000
  for (const base of [antes, depois]) if (existsSync(join(base, v.caminho))) utimesSync(join(base, v.caminho), t, t)
}

// O "banco": revisão e datas por memória, como o serviço de memória guardaria.
const estado = new Map<string, { revision: number; createdAt: string; updatedAt: string; originAgent: string }>()
for (const f of listMemoryFiles(depois)) {
  const iso = new Date(statSync(join(depois, f.relPath)).mtimeMs).toISOString()
  estado.set(f.relPath, { revision: 1, createdAt: iso, updatedAt: iso, originAgent: 'import' })
}
const mtimeOriginal = new Map([...estado].map(([k, v]) => [k, Date.parse(v.createdAt)]))
let agora = Date.parse('2026-11-27T12:00:00Z')

function entradas(): EntradaBibliotecario[] {
  disposeMemoryFileCache(depois)
  return listMemoryFiles(depois)
    .filter((f) => estado.has(f.relPath))
    .map((f) => {
      const e = estado.get(f.relPath)!
      const body = readFileSync(join(depois, f.relPath), 'utf8')
      return { relPath: f.relPath, title: f.relPath, hook: '', body, revision: e.revision, status: 'active' as const, createdAt: e.createdAt, updatedAt: e.updatedAt, originAgent: e.originAgent }
    })
}

const memory = {
  async propose(input: MemoryProposeInput): Promise<void> {
    if (input.op === 'create') {
      if (estado.has(input.relPath) || existsSync(join(depois, input.relPath))) throw new Error(`já existe: ${input.relPath}`)
      mkdirSync(dirname(join(depois, input.relPath)), { recursive: true })
      writeFileSync(join(depois, input.relPath), input.body ?? '', 'utf8')
      const iso = new Date(agora).toISOString()
      estado.set(input.relPath, { revision: 1, createdAt: iso, updatedAt: iso, originAgent: 'bibliotecario' })
      return
    }
    const e = estado.get(input.relPath)
    if (!e) throw new Error(`não existe: ${input.relPath}`)
    if (input.expectedRevision != null && input.expectedRevision !== e.revision) throw new Error(`revisão velha: ${input.relPath}`)
    if (input.op === 'update') {
      writeFileSync(join(depois, input.relPath), input.body ?? '', 'utf8')
      e.revision++
      e.updatedAt = new Date(agora).toISOString()
      e.originAgent = 'bibliotecario'
    } else if (input.op === 'retire') {
      const destino = join(depois, '.retired', input.relPath)
      mkdirSync(dirname(destino), { recursive: true })
      renameSync(join(depois, input.relPath), destino)
      estado.delete(input.relPath)
    } else throw new Error(`op inesperada: ${input.op}`)
  },
  async applyPending(): Promise<void> {}
}

const uso = { chamadas: 0, entrada: 0, saida: 0, cacheLido: 0, cacheCriado: 0, custoUsd: 0, falhas: 0 }
const perguntar: PerguntarIA = async (prompt) => {
  const r = spawnSync('claude', ['-p', '--model', modelo, '--output-format', 'json', '--system-prompt', 'Responda só com o JSON pedido.', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'], { input: prompt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300_000 })
  uso.chamadas++
  try {
    const j = JSON.parse(r.stdout)
    uso.entrada += j.usage?.input_tokens ?? 0
    uso.saida += j.usage?.output_tokens ?? 0
    uso.cacheLido += j.usage?.cache_read_input_tokens ?? 0
    uso.cacheCriado += j.usage?.cache_creation_input_tokens ?? 0
    uso.custoUsd += j.total_cost_usd ?? 0
    const tokens = (j.usage?.input_tokens ?? 0) + (j.usage?.cache_read_input_tokens ?? 0) + (j.usage?.cache_creation_input_tokens ?? 0) + (j.usage?.output_tokens ?? 0)
    // Mesmo contrato do app: o texto e os tokens (vão para o relatório da passada).
    return typeof j.result === 'string' ? { texto: j.result, tokens } : null
  } catch {
    uso.falhas++
    return null
  }
}

const todas: Array<MudancaPassada & { passada: number }> = []
const bloqueadas: string[] = []
const resumo: string[] = []
const total = passadas + passadasIA
for (let n = 1; n <= total; n++) {
  const comIA = n > passadas
  const es = entradas()
  // O mesmo preparo e as mesmas opções do app (bibliotecarioApp): temas gravados com a regra de certeza.
  const prep = await prepararParaBibliotecario(depois, { cacheDir: join(saida, 'cache'), pastasGenericas: PASTAS_GENERICAS, hoje: agora })
  const opcoes = { ...OPCOES_BIBLIOTECARIO_APP, loteIA: comIA ? lote : 0 }
  const plano = planejarPassada(es, prep, opcoes)
  const r = await aplicarPassada(plano, es, {
    memory,
    perguntar: comIA ? perguntar : undefined,
    sanitize: async (input) => (await sanitizeProposal(input, { vault: null })).input,
    temasExistentes: prep.ctx.sentido.temas(),
    now: agora,
    mtime: (relPath) => mtimeOriginal.get(relPath) ?? null
  }, opcoes)
  writeFileSync(join(saida, `passada-${String(n).padStart(2, '0')}.md`), relatorioMarkdown('ligado', plano, agora, r))
  for (const m of r.mudancas) todas.push({ ...m, passada: n })
  bloqueadas.push(...(r.bloqueadas ?? []))
  const linha = `passada ${n}${comIA ? ' (IA)' : ''}: ${r.mudancas.length} mudanças · temas ${plano.temas.length} · repetidas ${plano.repetidas.length} · recusadas ${r.falhas} · travadas ${r.bloqueadas?.length ?? 0}`
  resumo.push(linha)
  console.log(linha)
  agora += 3_600_000
  if (!comIA && r.mudancas.length === 0 && passadasIA === 0) break
  if (!comIA && r.mudancas.length === 0) n = passadas // pula direto para as passadas com IA
}
writeFileSync(join(saida, 'mudancas.json'), JSON.stringify(todas, null, 2))

// ---- nota contra a resposta certa (acervo caótico) ----
const linhas: string[] = ['# Simulação do bibliotecário', '', ...resumo.map((l) => `- ${l}`), '']
if (verdade.length) {
  // Pastas com apelido do gerador: o destino vale para os temas que o apelido serve.
  const APELIDO: Record<string, string[]> = { HortaFacil: ['horta-app'], horta: ['horta-app', 'horta-comunitaria'], bairro: ['horta-comunitaria'], vet: ['clinica-vet'], pets: ['clinica-vet', 'petshop'] }
  const temaCerto = (para: string, real: string): boolean => para === real || (APELIDO[para] ?? []).includes(real)
  const movidas = todas.filter((m) => m.acao === 'tema')
  const paraDe = (d: string): string => /→ (\S+)/.exec(d)?.[1] ?? ''
  const porTipo = new Map<string, { certo: number; errado: number }>()
  const errosTema: string[] = []
  for (const m of movidas) {
    const v = vPor.get(m.relPath)
    if (!v) continue
    const tipo = ['ruido', 'misto', 'geral'].includes(v.tema) ? v.tema : 'tema-de-verdade'
    const c = porTipo.get(tipo) ?? { certo: 0, errado: 0 }
    const ok = tipo === 'tema-de-verdade' && temaCerto(paraDe(m.detalhe), v.tema)
    ok ? c.certo++ : c.errado++
    porTipo.set(tipo, c)
    if (!ok && errosTema.length < 15) errosTema.push(`${m.relPath} (é ${v.tema}) → ${paraDe(m.detalhe)}`)
  }
  const soltasComTema = verdade.filter((v) => v.onde !== 'certa' && !['ruido', 'misto', 'geral'].includes(v.tema))
  const movidasCertas = porTipo.get('tema-de-verdade')?.certo ?? 0
  linhas.push('## Temas (memórias soltas ou na pasta errada)', '',
    `- soltas/erradas que TÊM tema de verdade: ${soltasComTema.length}; o bibliotecário pôs no tema certo: **${movidasCertas}**`,
    ...[...porTipo].map(([t, c]) => `- movidas que eram ${t}: ${c.certo} certas, ${c.errado} erradas`),
    '', 'Exemplos de erro:', ...errosTema.map((e) => `- ${e}`), '')

  const juntadas = todas.filter((m) => m.acao === 'juntar')
  let mesmoFato = 0
  let comContradicao = 0
  const errosJunta: string[] = []
  for (const m of juntadas) {
    const sai = /absorveu (\S+)/.exec(m.detalhe)?.[1] ?? ''
    const a = vPor.get(m.relPath)
    const b = vPor.get(sai)
    if (a?.fato && a.fato === b?.fato) {
      mesmoFato++
      if (a.papel === 'contradicao' || b?.papel === 'contradicao') comContradicao++
    } else if (errosJunta.length < 15) errosJunta.push(`${m.relPath} (${a?.fato ?? a?.tema}) + ${sai} (${b?.fato ?? b?.tema})`)
  }
  const grupos = new Map<string, number>()
  for (const v of verdade) if (v.fato && v.papel !== 'contradicao') grupos.set(v.fato, (grupos.get(v.fato) ?? 0) + 1)
  const paresPossiveis = [...grupos.values()].reduce((s, n) => s + Math.max(0, n - 1), 0)
  linhas.push('## Repetidas', '',
    `- repetidas que existem (junções possíveis): ${paresPossiveis}`,
    `- junções feitas: ${juntadas.length} · do mesmo fato: **${mesmoFato}** (destas, com a versão que mudou o valor: ${comContradicao}) · de fatos diferentes: **${juntadas.length - mesmoFato}**`,
    '', 'Junções erradas:', ...errosJunta.map((e) => `- ${e}`), '')

  const datas = todas.filter((m) => m.acao === 'datas')
  let datasOk = 0
  const errosData: string[] = []
  for (const m of datas) {
    const v = vPor.get(m.relPath)
    const mod = /modificada (\d{4}-\d{2}-\d{2})/.exec(m.detalhe)?.[1]
    if (v && mod === v.quando) datasOk++
    else if (errosData.length < 10) errosData.push(`${m.relPath}: gravou ${m.detalhe}; certo ${v?.quando}`)
  }
  linhas.push('## Datas', '', `- datas gravadas: ${datas.length} · modificada igual à de verdade: **${datasOk}**`, ...errosData.map((e) => `- ${e}`), '')
}
linhas.push('## Trava do texto', '', bloqueadas.length ? `- **${bloqueadas.length} travadas**: ${bloqueadas.join(', ')}` : '- nenhuma travada', '')
if (uso.chamadas) {
  linhas.push('## IA', '', `- chamadas: ${uso.chamadas} · falhas: ${uso.falhas} · entrada ${uso.entrada} · saída ${uso.saida} · cache lido ${uso.cacheLido} · cache criado ${uso.cacheCriado} · custo informado US$ ${uso.custoUsd.toFixed(3)}`, '')
}
writeFileSync(join(saida, 'nota.md'), linhas.join('\n'))
console.log(`\nnota: ${join(saida, 'nota.md')}`)
