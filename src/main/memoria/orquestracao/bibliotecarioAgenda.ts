/**
 * Quando o bibliotecário roda (D28: de 1 em 1 hora, fora da conversa).
 *
 * É um regulador com zona morta: a passada só trabalha se o acervo mudou desde a última
 * (assinatura = caminho + revisão de cada memória) ou se ficou trabalho pendente (lote da IA
 * que não coube). Sem mudança, não carrega o modelo de sentido nem chama a IA.
 * Uma passada por vez; erro numa passada não derruba o app nem a próxima.
 */
import { registrarDecisao } from '../../decisoes/registroDecisoes'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MemoryProposeInput } from '../../memory/memoryModel'
import {
  aplicarPassada,
  relatorioMarkdown,
  type EntradaBibliotecario,
  type ModoBibliotecario,
  type OpcoesPassada,
  type PerguntarIA,
  type PortaMemoria,
  type ResultadoAplicar
} from './bibliotecario'
import type { BuscaPreparada } from './preparar'
import { aplicarMudancas } from './bibliotecarioMover'
import { planejarComPreparo, type PassadaPlanejada } from './bibliotecarioPlano'

export const BIBLIOTECARIO_INTERVALO_MS = 60 * 60_000
/** Primeira passada alguns minutos depois de abrir: o app sobe sem disputar CPU/RAM. */
export const BIBLIOTECARIO_ATRASO_INICIAL_MS = 5 * 60_000
/** Sobrou lote da IA (layout antigo): a próxima passada vem logo — um lote por vez continua
 *  sendo o freio, mas 70 memórias saem em minutos, não em 7 horas. */
export const BIBLIOTECARIO_CONTINUAR_MS = 60_000
/** Passadas guardadas em `historico/` (as mais recentes). */
export const BIBLIOTECARIO_HISTORICO = 50

export interface DepsAgenda {
  modo(): ModoBibliotecario
  memory(): (PortaMemoria & { listEntries(q?: { status?: 'active' | 'retired' }): Promise<EntradaBibliotecario[]> }) | null
  memoriesDir(): string | null
  /** Onde o relatório vai (fora da pasta de memórias, senão vira memória). */
  relatorioDir(): string
  perguntar?: PerguntarIA
  sanitize(input: MemoryProposeInput): Promise<MemoryProposeInput>
  preparar(dir: string): Promise<BuscaPreparada>
  /** Montar e planejar fora do processo principal (no app, a thread do bibliotecário). Ausente =
   *  `preparar` + plano aqui mesmo (testes, app sem o bundle da thread). */
  planejar?(dir: string, entries: readonly EntradaBibliotecario[], opcoes?: OpcoesPassada): Promise<PassadaPlanejada>
  /** Data de modificação do arquivo (para memórias importadas — ver `datasConfiaveis`). */
  mtime?(relPath: string): number | null
  now?(): number
  log?(linha: string): void
  opcoes?: OpcoesPassada
}

export interface ResultadoPassada {
  status: 'desligado' | 'sem-acervo' | 'sem-mudanca' | 'ocupado' | 'feita' | 'erro'
  modo?: ModoBibliotecario
  resultado?: ResultadoAplicar
}

/** O que o "Organizar agora" diz ao usuário, em linguagem simples. */
export function mensagemDaPassada(r: ResultadoPassada): { ok: boolean; message: string } {
  if (r.status === 'desligado') return { ok: false, message: 'O bibliotecário está desligado (Configurações › Memorista).' }
  if (r.status === 'ocupado') return { ok: false, message: 'O bibliotecário já está organizando agora. Tente de novo em alguns minutos.' }
  if (r.status === 'sem-acervo') return { ok: false, message: 'Ainda não há memórias para organizar.' }
  if (r.status === 'erro') return { ok: false, message: 'A organização falhou. Os detalhes ficam no relatório do bibliotecário.' }
  if (r.status === 'sem-mudanca') return { ok: true, message: 'Nada mudou desde a última organização.' }
  const x = r.resultado
  if (r.modo === 'simulacao' || !x) return { ok: true, message: 'Simulação feita: veja o que ele faria no relatório do bibliotecário.' }
  const n = x.mudancas.length
  const ia = x.pendentesIA > 0 ? ` ${x.pendentesIA} ficaram para a próxima passada.` : ''
  return { ok: true, message: n ? `Organização feita: ${n} ${n === 1 ? 'memória ajustada' : 'memórias ajustadas'}.${ia}` : `Organização feita: tudo já estava em ordem.${ia}` }
}

function assinatura(entries: readonly EntradaBibliotecario[]): string {
  return entries.map((e) => `${e.relPath}#${e.revision}`).sort().join('|')
}

export class AgendaBibliotecario {
  private ultimaAssinatura = ''
  private pendente = false
  private rodando = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private parado = false

  constructor(private readonly deps: DepsAgenda) {}

  /** Uma passada agora (também usada pelo agendador). `forcar`: roda mesmo sem mudança no acervo
   *  (o "Organizar agora" de Configurações). Nunca lança. */
  async passada(opts: { forcar?: boolean } = {}): Promise<ResultadoPassada> {
    const modo = this.deps.modo()
    if (modo === 'desligado') return { status: 'desligado' }
    if (this.rodando) return { status: 'ocupado' }
    this.rodando = true
    try {
      const memory = this.deps.memory()
      const dir = this.deps.memoriesDir()
      if (!memory || !dir) return { status: 'sem-acervo' }
      const entries = (await memory.listEntries({ status: 'active' })).filter((e) => e.status === 'active')
      const sig = `${modo}::${assinatura(entries)}`
      if (!opts.forcar && sig === this.ultimaAssinatura && !this.pendente) return { status: 'sem-mudanca', modo }

      const now = this.deps.now?.() ?? Date.now()
      const { plano, temasExistentes, mover } = this.deps.planejar
        ? await this.deps.planejar(dir, entries, this.deps.opcoes)
        : planejarComPreparo(await this.deps.preparar(dir), entries, this.deps.opcoes)
      let resultado: ResultadoAplicar | undefined
      let moverPendentes = 0
      if (modo === 'ligado') {
        resultado = await aplicarPassada(plano, entries, {
          memory,
          perguntar: this.deps.perguntar,
          sanitize: this.deps.sanitize,
          temasExistentes,
          caminhoOcupado: async (relPath) => (await memory.listEntries()).some((e) => e.relPath.toLowerCase() === relPath.toLowerCase()),
          now,
          mtime: this.deps.mtime
        }, this.deps.opcoes)
        // Cada memória na pasta `<tema>/<nível>/`. Quem mudou nesta passada (tema, datas) fica para
        // a próxima, já com o tema novo — senão iria para a pasta do tema velho e mudaria de novo.
        const mexidas = new Set(resultado.mudancas.map((m) => m.relPath.toLowerCase()))
        const lista = (mover ?? []).filter((m) => !mexidas.has(m.de.toLowerCase()))
        const r = await aplicarMudancas(lista, memory, this.deps.sanitize)
        for (const f of r.feitas) resultado.mudancas.push({ acao: 'mover', relPath: f.de, detalhe: `→ ${f.para}` })
        resultado.falhas += r.falhas
        moverPendentes = r.pendentes + (mover ?? []).length - lista.length
      }
      await this.relatar(modo, plano, now, resultado)
      // Registro de decisões: cada mudança do bibliotecário (a vida da memória depois de criada).
      for (const m of resultado?.mudancas ?? []) registrarDecisao({ tipo: 'bibliotecario.acao', dados: { acao: m.acao, memoria: m.relPath, detalhe: m.detalhe.slice(0, 200), modo } })
      // Depois de gravar, o acervo mudou (revisões novas): a assinatura de agora já está
      // velha e a próxima passada relê. Pendente = lote da IA que não coube nesta.
      this.ultimaAssinatura = resultado?.mudancas.length ? '' : sig
      this.pendente = ((resultado?.pendentesIA ?? 0) > 0 && (resultado?.chamadasIA ?? 0) > 0) || (moverPendentes > 0 && !!resultado?.mudancas.length)
      this.deps.log?.(
        `[bibliotecario] ${modo}: ${plano.temas.length} temas, ${plano.repetidas.length} repetidas, ${plano.completar.length} no layout antigo` +
          (resultado ? `; gravou ${resultado.mudancas.length}, IA ${resultado.chamadasIA} (${resultado.tokensIA ?? 0} tokens), recusadas ${resultado.falhas}` : '')
      )
      return { status: 'feita', modo, resultado }
    } catch (error) {
      this.deps.log?.(`[bibliotecario] passada falhou: ${error instanceof Error ? error.message : String(error)}`)
      return { status: 'erro', modo }
    } finally {
      this.rodando = false
    }
  }

  /** Quanto esperar até a próxima passada: logo, se ficou lote da IA pendente. */
  proximaEspera(intervaloMs = BIBLIOTECARIO_INTERVALO_MS): number {
    return this.pendente ? Math.min(intervaloMs, BIBLIOTECARIO_CONTINUAR_MS) : intervaloMs
  }

  iniciar(intervaloMs = BIBLIOTECARIO_INTERVALO_MS, atrasoInicialMs = BIBLIOTECARIO_ATRASO_INICIAL_MS): () => void {
    const agendar = (ms: number): void => {
      if (this.parado) return
      this.timer = setTimeout(() => {
        void this.passada().finally(() => agendar(this.proximaEspera(intervaloMs)))
      }, ms)
      this.timer.unref?.()
    }
    agendar(atrasoInicialMs)
    return () => {
      this.parado = true
      if (this.timer) clearTimeout(this.timer)
    }
  }

  private async relatar(modo: ModoBibliotecario, plano: PassadaPlanejada['plano'], now: number, r?: ResultadoAplicar): Promise<void> {
    const dir = this.deps.relatorioDir()
    await mkdir(dir, { recursive: true })
    const md = relatorioMarkdown(modo, plano, now, r)
    await writeFile(join(dir, 'ultima-passada.md'), md, 'utf8')
    await writeFile(join(dir, 'ultima-passada.json'), JSON.stringify({ modo, quando: new Date(now).toISOString(), plano, resultado: r ?? null }, null, 2), 'utf8')
    // Histórico (monitoramento): uma cópia por passada, as últimas BIBLIOTECARIO_HISTORICO.
    // A passada só acontece quando o acervo muda, então isto cresce devagar.
    const hist = join(dir, 'historico')
    await mkdir(hist, { recursive: true })
    await writeFile(join(hist, `${new Date(now).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`), md, 'utf8')
    const antigos = (await readdir(hist)).filter((n) => n.endsWith('.md')).sort().slice(0, -BIBLIOTECARIO_HISTORICO)
    await Promise.all(antigos.map((n) => rm(join(hist, n), { force: true })))
  }
}
