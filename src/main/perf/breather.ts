/** Fatia de trabalho seguida no processo principal: abaixo de um quadro de tela (16 ms). */
const SLICE_MS = 10

/**
 * Pausa cooperativa para laço longo no processo principal, que é quem desenha a janela
 * e recebe o teclado: `await pause()` a cada item só devolve o loop de eventos quando a
 * fatia estourou. Não divide UM item grande, só a passagem de um item para o outro.
 */
export function breather(sliceMs = SLICE_MS): () => Promise<void> | undefined {
  let since = performance.now()
  return () => {
    if (performance.now() - since < sliceMs) return undefined
    return new Promise<void>((resolve) =>
      setImmediate(() => {
        since = performance.now()
        resolve()
      })
    )
  }
}

/** `items.map(fn)` com a pausa acima entre os itens. */
export async function mapBreathing<T, R>(items: readonly T[], fn: (item: T) => R): Promise<R[]> {
  const pause = breather()
  const out: R[] = []
  for (const item of items) {
    out.push(fn(item))
    await pause()
  }
  return out
}
