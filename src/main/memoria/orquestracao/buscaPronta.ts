/**
 * O que a escolha de memórias (escolhaNova.ts) pede à busca montada. Duas formas:
 * - `buscaLocal(ctx)`: a busca montada aqui mesmo (testes, scripts, app sem o bundle da thread);
 * - a remota (buscaHost.ts): a busca mora na thread buscaWorker.ts e só os resultados cruzam.
 * Montar a busca e procurar nela é trabalho pesado de CPU (1 a 2 s com mil memórias): no
 * processo principal, congelava a janela.
 */
import type { ContextoBusca } from './busca'
import { descerPorNivel, type Passo, type ResultadoDescida } from './descida'
import { candidatasComSinais, ESCOLHA_NOVA_CANDIDATAS, semContradicao, type CandidataComSinais, type ModeloEscolha } from './escolhaModelo'
import { TEMA_GERAL } from './fichas'

/** Quantas candidatas de outros assuntos a IA vê junto com as do tema (D84). */
export const FORA_DO_TEMA = 2

export interface OpcoesDescer {
  /** Catálogo do usuário (tema → palavras). A busca remota lê o dela; aqui vem de quem chama. */
  palavrasPorTema?: ReadonlyMap<string, readonly string[]>
  temaDaConversa: string | null
  aoPasso?: (p: Passo) => void
}

export interface MemoriaParecida {
  titulo: string
  texto: string
}

export interface BuscaPronta {
  /** A árvore em degraus (D72/D77). */
  descer(pedido: string, conversa: string, modelo: ModeloEscolha, o: OpcoesDescer): Promise<ResultadoDescida>
  /**
   * As candidatas para a IA: as do tema (e do 2º) + regras gerais, mais as `FORA_DO_TEMA` melhores
   * de outros assuntos como rede de segurança (D84). Sem tema, o acervo todo.
   */
  candidatas(pedido: string, conversa: string, temasIA: readonly string[] | null): Promise<CandidataComSinais[]>
  /** Tira as que contradizem outra escolhida (fica a mais nova). */
  semContradicao(ids: readonly string[]): Promise<string[]>
}

export function buscaLocal(ctx: ContextoBusca): BuscaPronta {
  return {
    descer: (pedido, conversa, modelo, o) => descerPorNivel(pedido, conversa, ctx, modelo, o),
    async candidatas(pedido, conversa, temasIA) {
      const ctxIA = temasIA ? { ...ctx, fichas: ctx.fichas.filter((f) => f.sempre || f.tema === TEMA_GERAL || temasIA.includes(f.tema)) } : ctx
      let comSinais = await candidatasComSinais(pedido, conversa, ctxIA, ESCOLHA_NOVA_CANDIDATAS)
      if (temasIA) {
        const doTema = new Set(comSinais.map((c) => c.ficha.id))
        const fora = (await candidatasComSinais(pedido, conversa, ctx, ESCOLHA_NOVA_CANDIDATAS)).filter((c) => !doTema.has(c.ficha.id)).slice(0, FORA_DO_TEMA)
        comSinais = [...comSinais.slice(0, ESCOLHA_NOVA_CANDIDATAS - fora.length), ...fora]
      }
      return comSinais
    },
    semContradicao: async (ids) => semContradicao(ids, ctx)
  }
}

/** As `n` memórias de sentido mais perto do texto (o PO procura o que já se sabe sobre a espera). */
export async function parecidasNoCtx(ctx: ContextoBusca, texto: string, n: number): Promise<MemoriaParecida[]> {
  const q = await ctx.sentido.consulta(texto)
  return ctx.fichas
    .map((f) => ({ f, cos: ctx.sentido.relevancia(q, f.id) }))
    .sort((a, b) => b.cos - a.cos)
    .slice(0, n)
    .map(({ f }) => ({ titulo: f.titulo, texto: f.gancho || f.texto }))
}
