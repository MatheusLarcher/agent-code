/**
 * Pasta montada por FUSE (Nuvra, Google Drive) recusa por um instante renomear ou apagar
 * um arquivo recém-fechado: responde EBUSY ("recurso ocupado") até processar o fechamento,
 * que o kernel avisa depois do `close`. Medido no Nuvra: falha na hora, passa ~250 ms
 * depois. Esse "ocupado" passageiro não é erro; repete com espera crescente (~16 s no total).
 */
const DELAYS_MS = [250, 500, 1000, 2000, 4000, 8000]

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

export async function retryBusy<T>(op: () => Promise<T>, delays: readonly number[] = DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op()
    } catch (error) {
      const busy = (error as NodeJS.ErrnoException | null)?.code === 'EBUSY'
      if (!busy || attempt >= delays.length) throw error
      await sleep(delays[attempt])
    }
  }
}
