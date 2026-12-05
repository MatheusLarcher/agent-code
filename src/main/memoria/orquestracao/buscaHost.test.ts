// @vitest-environment node
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { criarHostBusca, type HostBusca } from './buscaHost'
import type { PedidoBusca } from './buscaProtocolo'

/**
 * Thread de mentira, no protocolo do buscaWorker: 'aquecer' manda 2 passos e responde a thread;
 * 'parecidas' pede o cálculo de sentido ao processo principal e devolve o vetor; texto 'falhar'
 * responde erro e 'morrer' derruba a thread.
 */
const FALSA = `
import { parentPort, threadId } from 'node:worker_threads'
const calculos = new Map()
parentPort.on('message', (msg) => {
  if (msg.tipo === 'embed') return calculos.get(msg.id)?.(msg)
  const { id, pedido } = msg
  if (pedido.op === 'aquecer') {
    parentPort.postMessage({ tipo: 'passo', id, passo: { etapa: 'tema', ms: 1, dados: {} } })
    parentPort.postMessage({ tipo: 'passo', id, passo: { etapa: 'decisao', ms: 2, dados: {} } })
    return parentPort.postMessage({ tipo: 'resultado', id, resultado: threadId })
  }
  if (pedido.texto === 'morrer') process.exit(4)
  if (pedido.texto === 'falhar') return parentPort.postMessage({ tipo: 'erro', id, erro: 'acervo ilegível' })
  calculos.set(id, (r) => parentPort.postMessage(r.vetores ? { tipo: 'resultado', id, resultado: r.vetores } : { tipo: 'erro', id, erro: r.erro }))
  parentPort.postMessage({ tipo: 'embed', id, model: pedido.modelo, texts: [pedido.texto] })
})
`

function threadFalsa(): string {
  const file = join(mkdtempSync(join(tmpdir(), 'busca-host-')), 'falsa.mjs')
  writeFileSync(file, FALSA)
  return file
}

const base = { dir: 'C:/memorias', chave: 'v1', cacheDir: 'C:/cache', arquivoUso: 'C:/uso.jsonl', modelo: 'e5' }
const aquecer: PedidoBusca = { ...base, op: 'aquecer' }
const parecidas = (texto: string): PedidoBusca => ({ ...base, op: 'parecidas', texto, n: 3 })

let host: HostBusca | null = null
afterEach(() => {
  host?.parar()
  host = null
})

describe('criarHostBusca', () => {
  it('repassa os passos da árvore e devolve o resultado', async () => {
    host = criarHostBusca({ workerPath: threadFalsa(), embed: async () => [] })
    const passos: string[] = []
    const thread = await host.pedir(aquecer, (p) => passos.push(p.etapa))
    expect(typeof thread).toBe('number')
    expect(passos).toEqual(['tema', 'decisao'])
  })

  it('atende o cálculo de sentido que a thread pede (o modelo fica fora dela)', async () => {
    const pedidos: Array<[string, string[]]> = []
    host = criarHostBusca({
      workerPath: threadFalsa(),
      embed: async (model, texts) => {
        pedidos.push([model, texts])
        return texts.map((t) => [t.length])
      }
    })
    expect(await host.pedir(parecidas('abc'))).toEqual([[3]])
    expect(pedidos).toEqual([['e5', ['abc']]])
  })

  it('erro do cálculo de sentido e erro da busca chegam como rejeição', async () => {
    host = criarHostBusca({
      workerPath: threadFalsa(),
      embed: async () => {
        throw new Error('modelo fora do ar')
      }
    })
    await expect(host.pedir(parecidas('abc'))).rejects.toThrow(/modelo fora do ar/)
    await expect(host.pedir(parecidas('falhar'))).rejects.toThrow(/acervo ilegível/)
  })

  it('a thread que morre recusa o pedido e o próximo abre outra', async () => {
    host = criarHostBusca({ workerPath: threadFalsa(), embed: async () => [] })
    const primeira = await host.pedir(aquecer)
    await expect(host.pedir(parecidas('morrer'))).rejects.toThrow(/parou/)
    const segunda = await host.pedir(aquecer)
    expect(segunda).not.toBe(primeira)
  })
})
