import { describe, expect, it } from 'vitest'
import { summarizeStall, type CpuProfile } from './mainStallProfile'

const frame = (functionName: string, url = '', lineNumber = -1) => ({ functionName, url, lineNumber, columnNumber: 0 })

/** root > send > readFileSync ; root > (idle) ; root > (garbage collector) */
const profile = (samples: number[], deltasUs: number[]): CpuProfile => ({
  nodes: [
    { id: 1, callFrame: frame('(root)'), children: [2, 4, 5] },
    { id: 2, callFrame: frame('send', 'file:///app/out/main/index.js', 99), children: [3] },
    { id: 3, callFrame: frame('readFileSync', 'node:fs', 10) },
    { id: 4, callFrame: frame('(idle)') },
    { id: 5, callFrame: frame('(garbage collector)') }
  ],
  startTime: 1_000_000,
  endTime: 2_000_000,
  samples,
  timeDeltas: deltasUs
})

describe('summarizeStall', () => {
  it('atribui a travada à folha com a pilha, só dentro do intervalo', () => {
    // amostras a cada 10 ms: 0..90 ms; as de 30..60 ms caem na travada
    const samples = [4, 4, 4, 3, 3, 3, 5, 4, 4, 4]
    const deltas = samples.map(() => 10_000)
    const scripts = summarizeStall(profile(samples, deltas), 500, 535, 575)
    expect(scripts[0]).toMatchObject({ sourceFunctionName: 'readFileSync', sourceFile: 'node:fs', sourceLine: 11, stack: 'readFileSync < send', ms: 30 })
    expect(scripts[1]).toMatchObject({ sourceFunctionName: '(garbage collector)', ms: 10 })
    expect(scripts.find((s) => s.sourceFunctionName === '(idle)')).toBeUndefined()
  })

  it('fora do intervalo ou sem amostras: lista vazia', () => {
    expect(summarizeStall(profile([3, 3], [10_000, 10_000]), 0, 500, 600)).toEqual([])
    expect(summarizeStall({ ...profile([], []), samples: undefined, timeDeltas: undefined }, 0, 0, 10)).toEqual([])
  })

  it('arquivo vem só com o nome, sem pasta', () => {
    const [top] = summarizeStall(profile([2, 2], [5_000, 5_000]), 0, 0, 20)
    expect(top).toMatchObject({ sourceFunctionName: 'send', sourceFile: 'index.js', sourceLine: 100 })
  })
})
