import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BootstrapStore } from '../bootstrapStore'
import { CloudSync, PULL_EVERY_MS } from './cloudSync'

// Sem banco: localDraft devolve null, então cada rodada só conta a chamada.
function criar(emUso: () => boolean) {
  const rodadas = vi.fn(async () => null)
  const sync = new CloudSync({
    bootstrap: () => ({ cloudSyncEnabled: async () => true }) as unknown as BootstrapStore,
    localDraft: rodadas,
    installationId: () => 'pc',
    appVersion: 'teste',
    onStatus: () => undefined,
    emUso,
    log: () => undefined
  })
  return { sync, rodadas }
}

afterEach(() => vi.useRealTimers())

describe('CloudSync: busca periódica só com o app em uso', () => {
  it('parado e sem foco, não acorda a nuvem', async () => {
    vi.useFakeTimers()
    const { sync, rodadas } = criar(() => false)
    await sync.start()
    expect(rodadas).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(PULL_EVERY_MS * 2)
    expect(rodadas).toHaveBeenCalledTimes(1)
    await sync.stop()
  })

  it('com a janela em foco, busca a cada intervalo', async () => {
    vi.useFakeTimers()
    const { sync, rodadas } = criar(() => true)
    await sync.start()
    await vi.advanceTimersByTimeAsync(PULL_EVERY_MS * 2)
    expect(rodadas).toHaveBeenCalledTimes(3)
    await sync.stop()
  })

  it('mudança recente neste PC mantém a busca mesmo sem foco', async () => {
    vi.useFakeTimers()
    const { sync, rodadas } = criar(() => false)
    await sync.start()
    await vi.advanceTimersByTimeAsync(PULL_EVERY_MS - 20_000)
    sync.nudge()
    await vi.advanceTimersByTimeAsync(20_000)
    // nudge (envio) + busca do intervalo
    expect(rodadas).toHaveBeenCalledTimes(3)
    await sync.stop()
  })
})
