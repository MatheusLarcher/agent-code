/**
 * Leitura do registro de uso das memórias, sem nada do app (roda também na thread da busca,
 * buscaWorker.ts, que não pode importar a store do Electron). A escrita fica em registroUso.ts.
 */

export const lerLinhasUso = (texto: string): Record<string, unknown>[] =>
  texto.split('\n').flatMap((l) => {
    try {
      return l.trim() ? [JSON.parse(l) as Record<string, unknown>] : []
    } catch {
      return [] // linha quebrada (app fechado no meio da gravação): ignora
    }
  })

/**
 * Último envio de cada memória (P66, D28/D30): fast e curto são as memórias EM USO agora, não só as
 * escritas há pouco. Cada linha do registro com `enviadas` conta como uso daquelas memórias.
 * Vai para a ficha como `ultimoUsoEm` — o nível sai da data mais recente entre criação, modificação e uso.
 */
export function ultimoUsoPorMemoria(texto: string): Map<string, { ultimoUsoEm: number }> {
  const out = new Map<string, { ultimoUsoEm: number }>()
  for (const l of lerLinhasUso(texto)) {
    const quando = Date.parse(String(l.em))
    if (!Number.isFinite(quando) || !Array.isArray(l.enviadas)) continue
    for (const id of l.enviadas) {
      if (typeof id !== 'string') continue
      if ((out.get(id)?.ultimoUsoEm ?? -Infinity) < quando) out.set(id, { ultimoUsoEm: quando })
    }
  }
  return out
}
