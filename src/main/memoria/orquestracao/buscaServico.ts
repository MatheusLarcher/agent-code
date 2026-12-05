/**
 * O que a thread da busca (buscaWorker.ts) faz: guarda a busca montada e responde os pedidos.
 * Nada aqui pode importar 'electron' nem a store do app.
 *
 * Mesma regra de troca da busca que rodava no processo principal (P63): quando a `chave` muda,
 * monta a nova em segundo plano e, enquanto isso, responde com a anterior da mesma pasta —
 * inteira, nunca pela metade.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lerCatalogoTemas } from './bibliotecarioTemas'
import type { ContextoBusca } from './busca'
import { buscaLocal, parecidasNoCtx } from './buscaPronta'
import type { ConfigBusca, PedidoBusca } from './buscaProtocolo'
import type { Passo } from './descida'
import { lerModeloEscolha, type ModeloEscolha } from './escolhaModelo'
import { CATALOGO_TEMAS } from './fichas'
import modeloEscolhaRaw from './modeloEscolha.json'
import { grafoDoMonitor } from './monitorGrafo'
import { prepararBusca } from './preparar'
import { ultimoUsoPorMemoria } from './usoLeitura'

export type PrepararBusca = (cfg: ConfigBusca) => Promise<ContextoBusca>

function datasDeUso(arquivo: string): Map<string, { ultimoUsoEm: number }> {
  try {
    return ultimoUsoPorMemoria(readFileSync(arquivo, 'utf8'))
  } catch {
    return new Map()
  }
}

/** O catálogo de temas do usuário (D64), relido a cada pedido: arquivo pequeno. */
function catalogoDe(dir: string): Map<string, string[]> | undefined {
  try {
    return lerCatalogoTemas(readFileSync(join(dir, CATALOGO_TEMAS), 'utf8'))
  } catch {
    return undefined
  }
}

const prepararPadrao: PrepararBusca = async (cfg) =>
  (await prepararBusca(cfg.dir, { modelo: cfg.modelo, cacheDir: cfg.cacheDir, datas: datasDeUso(cfg.arquivoUso) })).ctx

export interface ServicoBusca {
  executar(pedido: PedidoBusca, aoPasso: (p: Passo) => void): Promise<unknown>
}

export function criarServicoBusca(preparar: PrepararBusca = prepararPadrao): ServicoBusca {
  let preparo: { chave: string; busca: Promise<ContextoBusca> } | null = null
  let pronta: { dir: string; ctx: ContextoBusca } | null = null
  let modelo: ModeloEscolha | null | undefined

  function ctxDe(cfg: ConfigBusca): Promise<ContextoBusca> {
    if (preparo?.chave !== cfg.chave) {
      const t = Date.now()
      const busca = preparar(cfg)
      preparo = { chave: cfg.chave, busca }
      busca.then(
        (ctx) => {
          if (preparo?.busca === busca) pronta = { dir: cfg.dir, ctx }
          console.log(`[memória] busca preparada (thread própria) em ${Date.now() - t} ms`)
        },
        () => {
          if (preparo?.busca === busca) preparo = null
        }
      )
    }
    return pronta?.dir === cfg.dir ? Promise.resolve(pronta.ctx) : preparo!.busca
  }

  const modeloPadrao = (): ModeloEscolha => {
    if (modelo === undefined) {
      try {
        modelo = lerModeloEscolha(modeloEscolhaRaw)
      } catch {
        modelo = null
      }
    }
    if (!modelo) throw new Error('modelo de escolha indisponível')
    return modelo
  }

  return {
    async executar(p, aoPasso) {
      const ctx = await ctxDe(p)
      const busca = buscaLocal(ctx)
      switch (p.op) {
        case 'aquecer':
          return ctx.fichas.length
        case 'descer':
          return busca.descer(p.pedido, p.conversa, modeloPadrao(), { palavrasPorTema: catalogoDe(p.dir), temaDaConversa: p.temaDaConversa, aoPasso })
        case 'candidatas':
          return busca.candidatas(p.pedido, p.conversa, p.temasIA)
        case 'semContradicao':
          return busca.semContradicao(p.ids)
        case 'parecidas':
          return parecidasNoCtx(ctx, p.texto, p.n)
        case 'grafoMonitor':
          return grafoDoMonitor(ctx)
      }
    }
  }
}
