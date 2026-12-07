import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startMainFreezeWatch, type MainFreezeRecord } from './mainFreezeWatch'
import type { CpuProfile } from './mainStallProfile'

let clock = 0
const calls: string[] = []
let stopProfile: () => CpuProfile = () => ({ nodes: [], startTime: 0, endTime: 0 })

const fakeSession = () => ({
  connect: () => calls.push('connect'),
  disconnect: () => calls.push('disconnect'),
  post: ((method: string, _params: unknown, cb?: (e: Error | null, r?: unknown) => void) => {
    calls.push(method)
    cb?.(null, method === 'Profiler.stop' ? { profile: stopProfile() } : {})
  }) as never
})

/** Avança o relógio e os timers juntos, em passos de 100 ms. */
function advance(ms: number): void {
  for (let i = 0; i < ms / 100; i++) {
    clock += 100
    vi.advanceTimersByTime(100)
  }
}

describe('startMainFreezeWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clock = 0
    calls.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('uso normal: grava a duração na hora e nunca liga o perfilador (ele mesmo trava)', () => {
    const logs: MainFreezeRecord[] = []
    const watch = startMainFreezeWatch({ log: (r) => logs.push(r), now: () => clock, session: fakeSession })
    watch.arm(60_000)
    advance(300)
    clock += 600 // o loop ficou parado 600 ms antes do próximo tique
    advance(100)
    expect(logs).toHaveLength(1)
    expect(logs[0].ms).toBe(600)
    expect(logs[0].scripts).toBeUndefined()
    advance(2_000)
    clock += 900
    advance(100)
    expect(logs).toHaveLength(2)
    expect(calls).toEqual([])
    watch.stop()
  })

  it('diagnóstico: liga o perfil uma vez e, no fim da janela, cada travada sai com quem ocupou o processo', () => {
    const logs: MainFreezeRecord[] = []
    const watch = startMainFreezeWatch({ log: (r) => logs.push(r), now: () => clock, session: fakeSession, profile: true })
    watch.arm(3_000)
    const startedAt = clock
    stopProfile = () => {
      // amostras de 10 ms em `deepClone` cobrindo todo o trecho
      const n = Math.round((clock - startedAt) / 10)
      return {
        nodes: [
          { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: -1, columnNumber: 0 }, children: [2] },
          { id: 2, callFrame: { functionName: 'deepClone', url: 'file:///x/out/main/index.js', lineNumber: 4, columnNumber: 0 } }
        ],
        startTime: 0,
        endTime: n * 10_000,
        samples: Array(n).fill(2),
        timeDeltas: Array(n).fill(10_000)
      }
    }
    advance(500)
    clock += 800
    advance(100)
    clock += 400
    advance(100)
    expect(logs).toHaveLength(0) // espera o fim da janela
    advance(3_000)
    expect(logs.map((l) => l.ms)).toEqual([800, 400])
    expect(logs[0].scripts?.[0]).toMatchObject({ sourceFunctionName: 'deepClone', sourceFile: 'index.js' })
    expect(calls.filter((c) => c === 'Profiler.start')).toHaveLength(1)
    expect(calls).toContain('disconnect')
    watch.stop()
  })

  it('diagnóstico com o inspector indisponível: não lança e grava sem pilha', () => {
    const logs: MainFreezeRecord[] = []
    const watch = startMainFreezeWatch({
      log: (r) => logs.push(r),
      now: () => clock,
      profile: true,
      session: () => {
        throw new Error('sem inspector')
      }
    })
    expect(() => watch.arm(1000)).not.toThrow()
    clock += 500
    advance(100)
    expect(logs).toHaveLength(1)
    watch.stop()
  })
})
