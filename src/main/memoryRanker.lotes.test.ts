// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

const lotes: number[] = []
vi.mock('@huggingface/transformers', () => ({
  env: {},
  pipeline: async () => async (texts: string[]) => {
    lotes.push(texts.length)
    return { tolist: () => texts.map((t) => [Number(t)]) }
  }
}))

describe('embed padrão (transformers.js)', () => {
  it('nunca manda mais de 16 textos por chamada ao modelo e devolve os vetores na ordem', async () => {
    // ~4 mil gatilhos numa chamada só derrubavam o processo principal do Electron (SIGTRAP no Linux).
    const { embedderFor } = await import('./memoryRanker')
    const textos = Array.from({ length: 40 }, (_, i) => String(i))

    const vetores = await embedderFor({ model: 'modelo-de-teste' })(textos)

    expect(lotes).toEqual([16, 16, 8])
    expect(vetores).toEqual(textos.map((t) => [Number(t)]))
  })
})
