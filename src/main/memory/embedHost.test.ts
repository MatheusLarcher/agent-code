// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createEmbedHost, type EmbedHost } from './embedHost'

/** Worker de mentira: vetor = [número do texto, tamanho do lote]; 'falhar' e 'morrer' simulam defeitos. */
const ECO = `
import { parentPort, threadId } from 'node:worker_threads'
parentPort.on('message', (req) => {
  if (req.texts.includes('morrer')) process.exit(3)
  if (req.texts.includes('falhar')) return parentPort.postMessage({ id: req.id, error: 'modelo quebrado' })
  if (req.texts.includes('quem')) return parentPort.postMessage({ id: req.id, vectors: [[threadId]] })
  parentPort.postMessage({ id: req.id, vectors: req.texts.map((t) => [Number(t), req.texts.length]) })
})
`

function ecoWorker(): string {
  const file = join(mkdtempSync(join(tmpdir(), 'embed-host-')), 'eco.mjs')
  writeFileSync(file, ECO)
  return file
}

let host: EmbedHost | null = null
afterEach(() => {
  host?.stop()
  host = null
})

describe('createEmbedHost', () => {
  it('calcula fora da thread principal, em lotes de 16, na ordem certa', async () => {
    host = createEmbedHost({ workerPath: ecoWorker() })
    const textos = Array.from({ length: 40 }, (_, i) => String(i))

    const vetores = await host.embed('modelo', textos)

    expect(vetores.map((v) => v[0])).toEqual(textos.map(Number))
    expect(vetores.map((v) => v[1])).toEqual([...Array(32).fill(16), ...Array(8).fill(8)])
    expect(host.running()).toBe(true)
  })

  it('erro do modelo vira rejeição com a mensagem', async () => {
    host = createEmbedHost({ workerPath: ecoWorker() })
    await expect(host.embed('modelo', ['falhar'])).rejects.toThrow(/modelo quebrado/)
  })

  it('o processo que morre recusa o pedido e o próximo sobe outro', async () => {
    host = createEmbedHost({ workerPath: ecoWorker() })
    const [[primeiro]] = await host.embed('modelo', ['quem'])
    await expect(host.embed('modelo', ['morrer'])).rejects.toThrow(/parou/)
    const [[segundo]] = await host.embed('modelo', ['quem'])
    expect(segundo).not.toBe(primeiro)
  })

  it('parado sem uso, libera o processo; o próximo pedido sobe outro', async () => {
    host = createEmbedHost({ workerPath: ecoWorker(), idleMs: 30 })
    await host.embed('modelo', ['1'])
    await new Promise((r) => setTimeout(r, 120))
    expect(host.running()).toBe(false)
    expect(await host.embed('modelo', ['2'])).toEqual([[2, 1]])
  })

  it('sem o bundle do worker, calcula na própria thread', async () => {
    const chamadas: string[][] = []
    host = createEmbedHost({
      workerPath: null,
      inline: async (_model, texts) => {
        chamadas.push(texts)
        return texts.map((t) => [t.length])
      }
    })
    expect(await host.embed('modelo', ['ab', 'c'])).toEqual([[2], [1]])
    expect(chamadas).toEqual([['ab', 'c']])
    expect(host.running()).toBe(false)
  })

  it('lista vazia não sobe processo', async () => {
    host = createEmbedHost({ workerPath: ecoWorker() })
    expect(await host.embed('modelo', [])).toEqual([])
    expect(host.running()).toBe(false)
  })
})
