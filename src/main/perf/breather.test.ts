// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mapBreathing } from './breather'

const burn = (ms: number): void => {
  const end = performance.now() + ms
  while (performance.now() < end) { /* ocupa a thread */ }
}

describe('mapBreathing', () => {
  it('mantém ordem e resultado e deixa o loop de eventos rodar no meio', async () => {
    let turns = 0
    let running = true
    const spin = (): void => {
      turns++
      if (running) setImmediate(spin)
    }
    setImmediate(spin)
    const out = await mapBreathing([1, 2, 3, 4, 5, 6], (n) => {
      burn(12)
      return n * 2
    })
    running = false
    expect(out).toEqual([2, 4, 6, 8, 10, 12])
    expect(turns).toBeGreaterThanOrEqual(3)
  })
})
