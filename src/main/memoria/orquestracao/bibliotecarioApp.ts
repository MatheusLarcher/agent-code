/**
 * Liga o bibliotecário ao app: serviço de memória, cofre, IA pelo caminho dos observadores
 * (login do Claude, sem chave de API — E10) e o modo escolhido em Configurações.
 * Fica fora do `index.ts` para ele não crescer mais.
 */
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { PASTAS_GENERICAS } from './bibliotecario'
import { BIBLIOTECARIO_PADRAO, isAutoModel, type MemoristaConfig } from '../../../shared/ipc'
import { memoryService, secretSink } from '../../memory/memoryRuntime'
import { sanitizeProposal } from '../../memory/memorySecrets'
import { runObserverAttempt } from '../../observerQuery'
import { getCacheInfo } from '../../store'
import { AgendaBibliotecario } from './bibliotecarioAgenda'
import { entradasParaThread, type PassadaPlanejada, type PedidoPlanejar } from './bibliotecarioPlano'
import { caminhoDaThread, criarHostBusca } from './buscaHost'
import { calcularSentido } from '../../memoryRanker'
import { OPCOES_BIBLIOTECARIO_APP, prepararParaBibliotecario } from './preparar'

/**
 * Monta e planeja a passada na thread do bibliotecário (2,5 a 3,5 s de CPU com mil memórias: no
 * processo principal, congelava a janela). Uma thread por passada: fechada no fim, a memória
 * que a busca montada ocupa volta logo. `null` sem o bundle da thread (testes).
 */
function planejarNaThread(pasta: string): ((dir: string, entries: Parameters<typeof entradasParaThread>[0], opcoes?: PedidoPlanejar['opcoes']) => Promise<PassadaPlanejada>) | null {
  const workerPath = caminhoDaThread('bibliotecarioWorker.js')
  if (!workerPath) return null
  return async (dir, entries, opcoes) => {
    const host = criarHostBusca<PedidoPlanejar>({ workerPath, embed: calcularSentido })
    try {
      return (await host.pedir({ dir, pasta, pastasGenericas: [...PASTAS_GENERICAS], entries: entradasParaThread(entries), ...(opcoes ? { opcoes } : {}) })) as PassadaPlanejada
    } finally {
      host.parar()
    }
  }
}

/** Modelo do bibliotecário: o do memorista; no Automático, Sonnet (lote de 10 memórias). */
export function modeloBibliotecario(cfg: MemoristaConfig): string {
  return isAutoModel(cfg.model) ? 'claude-sonnet-5-5' : cfg.model
}

export function iniciarBibliotecario(opts: { config(): MemoristaConfig; dadosDir: string; log?(linha: string): void }): { parar(): void; agenda: AgendaBibliotecario } {
  const pasta = join(opts.dadosDir, 'bibliotecario')
  const planejar = planejarNaThread(pasta)
  const agenda = new AgendaBibliotecario({
    modo: () => {
      const cfg = opts.config()
      // Memorista desligado = o usuário não quer IA mexendo nas memórias: o bibliotecário segue.
      return cfg.enabled === false ? 'desligado' : cfg.bibliotecario ?? BIBLIOTECARIO_PADRAO
    },
    memory: () => memoryService(),
    memoriesDir: () => getCacheInfo().memoriesDir || null,
    relatorioDir: () => pasta,
    perguntar: async (prompt) => {
      const r = await runObserverAttempt({ prompt, model: modeloBibliotecario(opts.config()), provider: 'claude' })
      return r.state === 'completed' ? { texto: r.text, tokens: r.tokens ?? 0 } : null
    },
    sanitize: async (input) => (await sanitizeProposal(input, { vault: secretSink() })).input,
    // Tudo no e5 (um modelo de sentido só): temas com a regra de certeza e o catálogo (D63/D64), repetidas, ligações.
    preparar: (dir) => prepararParaBibliotecario(dir, { cacheDir: pasta, pastasGenericas: PASTAS_GENERICAS }),
    ...(planejar ? { planejar } : {}),
    opcoes: OPCOES_BIBLIOTECARIO_APP,
    mtime: (relPath) => {
      const dir = getCacheInfo().memoriesDir
      try {
        return dir ? statSync(join(dir, relPath)).mtimeMs : null
      } catch {
        return null
      }
    },
    log: opts.log
  })
  return { parar: agenda.iniciar(), agenda }
}
