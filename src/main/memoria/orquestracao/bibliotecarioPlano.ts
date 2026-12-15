/**
 * A parte pesada de uma passada do bibliotecário: montar a busca (duas vezes: antes e depois dos
 * temas), planejar e decidir a pasta de cada memória (`<tema>/<nível>/`). Medido com mil memórias: 2,5 a 3,5 s de CPU de
 * uma vez — no processo principal, congelava a janela no meio da conversa. No app roda na thread
 * bibliotecarioWorker.ts; o resto da passada (gravar, perguntar à IA) segue no processo principal.
 * Nada aqui importa 'electron' nem a store do app.
 */
import { planejarPassada, type EntradaBibliotecario, type OpcoesPassada, type PlanoPassada } from './bibliotecario'
import { planejarMudancas, type Mudanca } from './bibliotecarioMover'
import type { BuscaPreparada } from './preparar'

export interface PassadaPlanejada {
  plano: PlanoPassada
  /** Os temas do acervo, para a IA escolher entre eles ao rearmonizar. */
  temasExistentes: string[]
  /** Memórias fora da pasta `<tema>/<nível>/` e para onde vão (bibliotecarioMover.ts). */
  mover: Mudanca[]
}

/** O que a thread do bibliotecário recebe. */
export interface PedidoPlanejar {
  dir: string
  /** Pasta do bibliotecário (o cache de vetores fica dentro dela). */
  pasta: string
  pastasGenericas: string[]
  entries: EntradaBibliotecario[]
  opcoes?: OpcoesPassada
}

export function planejarComPreparo(prep: BuscaPreparada, entries: readonly EntradaBibliotecario[], opcoes?: OpcoesPassada): PassadaPlanejada {
  const mover = planejarMudancas(prep.ctx.fichas, new Map(entries.map((e) => [e.relPath, e.body])))
  return { plano: planejarPassada(entries, prep, opcoes), temasExistentes: prep.ctx.sentido.temas(), mover }
}

/** Só os campos que o plano usa, em objeto simples (vai para a thread por cópia). */
export function entradasParaThread(entries: readonly EntradaBibliotecario[]): EntradaBibliotecario[] {
  return entries.map(({ relPath, title, hook, body, revision, status, createdAt, updatedAt, originAgent }) => ({
    relPath,
    title,
    hook,
    body,
    revision,
    status,
    createdAt,
    updatedAt,
    ...(originAgent === undefined ? {} : { originAgent })
  }))
}
