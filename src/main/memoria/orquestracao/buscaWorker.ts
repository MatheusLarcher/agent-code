/**
 * Thread da busca de memórias (worker_threads), construída em out/main/buscaWorker.js e aberta
 * por buscaHost.ts. Monta a busca (fichas, vetores, catálogo, grafos) e procura nela fora do
 * processo principal: lá, isso congelava a janela por 1 a 2 s a cada mensagem.
 */
import type { PedidoBusca } from './buscaProtocolo'
import { criarServicoBusca } from './buscaServico'
import { servirNaThread } from './servirNaThread'

const servico = criarServicoBusca()
servirNaThread<PedidoBusca>((pedido, aoPasso) => servico.executar(pedido, aoPasso))
