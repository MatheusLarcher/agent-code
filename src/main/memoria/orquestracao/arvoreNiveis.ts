/**
 * Árvore das memórias por nível (P56, D30/D43): visão GERADA pelo bibliotecário para ler —
 * dentro de cada tema, um arquivo por nível (observações, fast, curto, médio, longo), memórias
 * da mais recente para a mais antiga, e um índice com a contagem e os temas ligados.
 * Não é a memória (os .md seguem sendo) e não entra na busca: fica na pasta de dados do app.
 */
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { ContextoBusca } from './busca'
import type { FichaMemoria, Nivel } from './fichas'

const ORDEM: readonly Nivel[] = ['observacao', 'fast', 'curto', 'medio', 'longo']
const NOME: Record<Nivel, string> = { observacao: 'Observações', fast: 'Fast (até 1 dia)', curto: 'Curto (até 7 dias)', medio: 'Médio (até 60 dias)', longo: 'Longo' }
const ARQUIVO: Record<Nivel, string> = { observacao: 'observacoes.md', fast: 'fast.md', curto: 'curto.md', medio: 'medio.md', longo: 'longo.md' }

const data = (f: FichaMemoria): number => Math.max(f.modificadaEm ?? -Infinity, f.criadaEm ?? -Infinity)
const dia = (t: number): string => (Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : 'sem data')
const pasta = (tema: string): string => tema.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'sem-tema'

/** Caminho relativo → conteúdo. Sem as aposentadas (`substitui`). */
export function arvoreNiveis(ctx: ContextoBusca): Map<string, string> {
  const aposentadas = ctx.grafos.aposentadas()
  const porTema = new Map<string, FichaMemoria[]>()
  for (const f of ctx.fichas) if (!aposentadas.has(f.id)) porTema.set(f.tema, [...(porTema.get(f.tema) ?? []), f])
  const temas = [...porTema.keys()].sort((a, b) => porTema.get(b)!.length - porTema.get(a)!.length || a.localeCompare(b))
  const saida = new Map<string, string>()
  const linhas = [
    `# Árvore das memórias`,
    '',
    `Gerada pelo bibliotecário em ${dia(ctx.hoje)}. É só para ler: as memórias continuam nos arquivos de sempre.`,
    `Nível pela data mais recente (criação ou modificação); observações não envelhecem.`,
    '',
    `| Tema | ${ORDEM.map((n) => NOME[n].split(' ')[0]).join(' | ')} | Total | Temas ligados |`,
    `|---|${ORDEM.map(() => '---:').join('|')}|---:|---|`
  ]
  for (const tema of temas) {
    const fichas = porTema.get(tema)!
    const contagem = ORDEM.map((n) => fichas.filter((f) => f.nivel === n).length)
    const ligados = ctx.grafos.temasLigados(tema).slice(0, 3).map((l) => l.tema).join(', ')
    linhas.push(`| [${tema}](${pasta(tema)}/) | ${contagem.join(' | ')} | ${fichas.length} | ${ligados || '—'} |`)
    for (const n of ORDEM) {
      const doNivel = fichas.filter((f) => f.nivel === n).sort((a, b) => data(b) - data(a) || a.id.localeCompare(b.id))
      if (!doNivel.length) continue
      const itens = doNivel.map(
        (f) => `- **${f.titulo}**${f.sempre ? ' · sempre vai' : ''} — ${dia(data(f))} · importância ${f.importancia} · \`${f.id}\`${f.gancho ? `\n  ${f.gancho}` : ''}`
      )
      saida.set(`${pasta(tema)}/${ARQUIVO[n]}`, [`# ${tema} — ${NOME[n]}`, '', `${doNivel.length} memória(s), da mais recente para a mais antiga.`, '', ...itens, ''].join('\n'))
    }
  }
  if (aposentadas.size) linhas.push('', `${aposentadas.size} memória(s) aposentada(s) por outra mais nova ficam fora da árvore.`)
  saida.set('indice.md', linhas.join('\n') + '\n')
  return saida
}

/** Grava a árvore em `destino` de uma vez: monta ao lado e troca a pasta (quem lê nunca vê pela metade). */
export async function gravarArvore(destino: string, arquivos: ReadonlyMap<string, string>): Promise<void> {
  const nova = `${destino}.nova`
  const velha = `${destino}.velha`
  await rm(nova, { recursive: true, force: true })
  for (const [rel, conteudo] of arquivos) {
    await mkdir(dirname(join(nova, rel)), { recursive: true })
    await writeFile(join(nova, rel), conteudo, 'utf8')
  }
  await rm(velha, { recursive: true, force: true })
  await rename(destino, velha).catch(() => undefined) // primeira vez: não existe
  await rename(nova, destino)
  await rm(velha, { recursive: true, force: true })
}
