// Mede o "pôr no tema certo" do bibliotecário no acervo caótico (verdade.json), sem IA, 0 tokens.
// Compara estratégias pelo que importa para gravar sozinho: das trocas feitas, quantas estão
// certas (precisão) e quantas das memórias com tema de verdade ele resolveu (cobertura).
//
//   npx esbuild scripts/arvore/medir-temas.ts --bundle --platform=node --format=esm --packages=external --outfile=scripts/arvore/.medir-temas.tmp.mjs
//   node scripts/arvore/.medir-temas.tmp.mjs --acervo <pasta com memorias/ e verdade.json> [--modelo <id>] [--cache-vetores <pasta>]
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PASTAS_GENERICAS } from '../../src/main/memoria/orquestracao/bibliotecario'
import { decidirTemas, lerCatalogoTemas, REGRA_GRAVAR_TEMAS, type OpcoesTemas } from '../../src/main/memoria/orquestracao/bibliotecarioTemas'
import { prepararBusca } from '../../src/main/memoria/orquestracao/preparar'
import { montarSentido } from '../../src/main/memoria/orquestracao/sentido'
import type { FichaMemoria } from '../../src/main/memoria/orquestracao/fichas'

const arg = (k: string): string | undefined => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const acervo = resolve(arg('acervo') ?? '')
const LOO = process.argv.includes('--loo') || process.argv.includes('--propor')
const verdade: Array<{ caminho: string; tema: string; onde: string; fato: string | null }> = LOO ? [] : JSON.parse(readFileSync(join(acervo, 'verdade.json'), 'utf8')).memorias
const vPor = new Map(verdade.map((v) => [v.caminho, v.tema]))
// Fragmento ("Rascunho: algo com Pedro"): o gerador deu um tema, mas o texto não diz qual — o certo é NÃO trocar.
const comFato = new Set(verdade.filter((v) => v.fato).map((v) => v.caminho))
const { ctx } = await prepararBusca(join(acervo, 'memorias'), { modelo: arg('modelo'), cacheDir: arg('cache-vetores'), hoje: Date.parse('2026-11-27T12:00:00Z') })

// Pasta-sinônimo (vet → clinica-vet): o tema de verdade da maioria das memórias da pasta.
const pastaVale = new Map<string, string>()
{
  const cont = new Map<string, Map<string, number>>()
  for (const f of ctx.fichas) {
    const t = vPor.get(f.id)
    if (!t || !f.id.includes('/')) continue
    const m = cont.get(f.tema) ?? new Map<string, number>()
    m.set(t, (m.get(t) ?? 0) + 1)
    cont.set(f.tema, m)
  }
  // Só pasta de UM assunto (maioria ≥ 60% e não ruído): pasta genérica não vale tema nenhum.
  for (const [pasta, m] of cont) {
    const [[t, n]] = [...m].sort((a, b) => b[1] - a[1])
    const total = [...m.values()].reduce((a, b) => a + b, 0)
    pastaVale.set(pasta, n / total >= 0.6 && !['ruido', 'geral', 'misto'].includes(t) ? t : `(genérica ${pasta})`)
  }
}
const SEM_TEMA = new Set(['ruido', 'geral', 'misto'])

function medir(nome: string, o: OpcoesTemas): void {
  const r = decidirTemas(ctx.fichas, ctx.sentido, o)
  let trocas = 0, certas = 0, comTema = 0, resolvidas = 0, fragMovido = 0, ruidoMovido = 0
  for (const s of r) {
    const t = vPor.get(s.id)
    if (!t) continue
    const fato = comFato.has(s.id) && !SEM_TEMA.has(t)
    if (fato) comTema++
    if (!s.para) continue
    trocas++
    const vale = s.para === t ? t : pastaVale.get(s.para) ?? s.para
    if (vale !== t && process.env.ERROS === nome) console.log(`  erro: ${s.id} (é ${t}) → ${s.para}`)
    if (vale === t) { certas++; if (fato) resolvidas++ } else if (SEM_TEMA.has(t)) ruidoMovido++
    else if (!fato) fragMovido++
  }
  const pct = (a: number, b: number): string => `${b ? ((100 * a) / b).toFixed(0) : '-'}%`
  console.log(`${nome.padEnd(44)} trocas ${String(trocas).padStart(3)} · certas ${String(certas).padStart(3)} (${pct(certas, trocas).padStart(4)}) · erradas: ruído ${ruidoMovido}, fragmento ${fragMovido}, outro tema ${trocas - certas - ruidoMovido - fragMovido} · com conteúdo resolvidas ${resolvidas}/${comTema} (${pct(resolvidas, comTema)})`)
}

const G0 = { pastasGenericas: PASTAS_GENERICAS }
const catalogo = arg('catalogo') ? lerCatalogoTemas(readFileSync(resolve(arg('catalogo')!), 'utf8')) : undefined

// --propor: o que o bibliotecário do app faria neste acervo (regra gravada + catálogo), sem gravar.
if (process.argv.includes('--propor')) {
  const r = decidirTemas(ctx.fichas, ctx.sentido, { ...G0, ...REGRA_GRAVAR_TEMAS, palavrasPorTema: catalogo })
  console.log(`avaliadas ${r.length}; trocaria ${r.filter((s) => s.para && s.para !== s.de).length}`)
  for (const s of r) console.log(`  ${s.id}: ${s.de} → ${s.para && s.para !== s.de ? s.para : '(fica)'}${s.segundo ? ` · 1º ${s.nota.toFixed(3)} 2º ${s.segundo.tema} ${s.segundo.nota.toFixed(3)}` : ''}`)
  process.exit(0)
}

// Acervo REAL (--loo): esconde o tema de uma memória por vez e vê se ele volta certo pelas outras.
if (LOO) {
  const norm = (t: string): string => t.trim().split(/\s+/)[0]
  const base: FichaMemoria[] = ctx.fichas.map((f) => ({ ...f, tema: norm(f.tema) }))
  const vetores = new Map(base.map((f) => [f.id, [...(ctx.sentido.vetor(f.id) ?? [])]]))
  const cont = new Map<string, number>()
  for (const f of base) cont.set(f.tema, (cont.get(f.tema) ?? 0) + 1)
  const alvos = base.filter((f) => f.tema !== 'geral' && (cont.get(f.tema) ?? 0) >= 3)
  const medirLoo = (nome: string, o: OpcoesTemas): void => {
    let trocas = 0, certas = 0
    const erros: string[] = []
    for (const alvo of alvos) {
      const fs = base.map((f) => (f.id === alvo.id ? { ...f, tema: 'geral', temaDeclarado: false } : f))
      const s = decidirTemas(fs, montarSentido(fs, vetores, async () => []), o).find((x) => x.id === alvo.id)
      if (!s?.para) continue
      trocas++
      if (s.para === alvo.tema) certas++
      else if (erros.length < 6) erros.push(`${alvo.id} (é ${alvo.tema}) → ${s.para}`)
    }
    console.log(`${nome.padEnd(44)} trocas ${String(trocas).padStart(3)} · certas ${String(certas).padStart(3)} (${trocas ? ((100 * certas) / trocas).toFixed(0) : '-'}%) · resolveu ${certas}/${alvos.length} (${((100 * certas) / alvos.length).toFixed(0)}%)${erros.length ? `\n    erros: ${erros.join(' · ')}` : ''}`)
  }
  medirLoo('A atual (média, corte 0,40)', { estrategia: 'media' })
  medirLoo('D63 (regra gravada hoje)', REGRA_GRAVAR_TEMAS)
  for (const zMin of [1.5, 2, 2.5, 3]) medirLoo(`D63 + z contra os outros z${zMin}`, { ...REGRA_GRAVAR_TEMAS, zContraOutros: true, zMin })
  if (catalogo) {
    medirLoo('D63 + catálogo', { ...REGRA_GRAVAR_TEMAS, palavrasPorTema: catalogo })

  }
  process.exit(0)
}
medir('A atual (média, corte 0,40)', { ...G0, estrategia: 'media' })
medir('D63 (regra gravada hoje)', { ...G0, ...REGRA_GRAVAR_TEMAS })
for (const zMin of [1.5, 2, 2.5, 3, 3.5, 4]) medir(`D63 + z contra os outros z${zMin}`, { ...G0, ...REGRA_GRAVAR_TEMAS, zContraOutros: true, zMin })

// Diagnóstico: posição do tema certo entre os destinos, pelo sentido (perfil = média).
if (process.argv.includes('--diag')) {
  const r = decidirTemas(ctx.fichas, ctx.sentido, { ...G0 })
  const destinos = [...new Set(ctx.fichas.filter((f) => !r.some((s) => s.id === f.id) && f.tema !== 'geral').map((f) => f.tema))]
  const pos: number[] = []
  const ex: string[] = []
  for (const s of r) {
    const t = vPor.get(s.id)
    if (!t || SEM_TEMA.has(t)) continue
    const v = ctx.sentido.vetor(s.id)
    const ord = destinos.map((d) => ({ d, n: ctx.sentido.cos(v, ctx.sentido.perfil(d)) })).sort((a, b) => b.n - a.n)
    const i = ord.findIndex((x) => (pastaVale.get(x.d) ?? x.d) === t)
    pos.push(i + 1)
    if (ex.length < 12 && i !== 0) ex.push(`${s.id} (é ${t}) → 1º ${ord[0].d} ${ord[0].n.toFixed(2)} · certo em ${i + 1}º ${ord[i]?.n.toFixed(2)}`)
  }
  const c = (k: number): number => pos.filter((p) => p > 0 && p <= k).length
  console.log(`destinos: ${destinos.join(', ')}`)
  console.log(`tema certo em 1º ${c(1)}, até 3º ${c(3)}, sem destino ${pos.filter((p) => p === 0).length}, de ${pos.length}`)
  console.log(ex.join('\n'))
}
