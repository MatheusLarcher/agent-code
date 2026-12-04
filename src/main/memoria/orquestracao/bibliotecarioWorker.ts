/**
 * Thread do bibliotecário (worker_threads), construída em out/main/bibliotecarioWorker.js e aberta
 * por bibliotecarioApp.ts uma vez por passada: monta a busca e planeja (bibliotecarioPlano.ts)
 * fora do processo principal.
 */
import { planejarComPreparo, type PedidoPlanejar } from './bibliotecarioPlano'
import { prepararParaBibliotecario } from './preparar'
import { servirNaThread } from './servirNaThread'

servirNaThread<PedidoPlanejar>(async (p) => {
  if (typeof p?.dir !== 'string' || typeof p.pasta !== 'string' || !Array.isArray(p.entries)) throw new Error('pedido do bibliotecário inválido')
  const prep = await prepararParaBibliotecario(p.dir, { cacheDir: p.pasta, pastasGenericas: p.pastasGenericas ?? [] })
  return planejarComPreparo(prep, p.entries, p.opcoes)
})
