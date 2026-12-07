// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ContextoBusca } from './busca'
import type { ConfigBusca } from './buscaProtocolo'
import { criarServicoBusca } from './buscaServico'

/** Contexto mínimo: só fichas e um sentido que dá nota pela posição na lista. */
function ctxCom(titulos: string[]): ContextoBusca {
  const fichas = titulos.map((t, i) => ({ id: `${t}.md`, titulo: t, gancho: `gancho ${t}`, texto: '', sempre: false, ordem: i }))
  return {
    fichas,
    sentido: {
      consulta: async () => [1],
      relevancia: (_q: number[], id: string) => fichas.length - fichas.findIndex((f) => f.id === id)
    }
  } as unknown as ContextoBusca
}

const cfg = (chave: string, dir = 'C:/memorias'): ConfigBusca => ({ dir, chave, cacheDir: 'C:/cache', arquivoUso: 'C:/uso.jsonl', modelo: 'e5' })

describe('criarServicoBusca', () => {
  it('monta a busca uma vez por chave e responde os pedidos com ela', async () => {
    const montagens: string[] = []
    const servico = criarServicoBusca(async (c) => {
      montagens.push(c.chave)
      return ctxCom(['a', 'b', 'c'])
    })

    expect(await servico.executar({ ...cfg('v1'), op: 'aquecer' }, () => undefined)).toBe(3)
    const parecidas = await servico.executar({ ...cfg('v1'), op: 'parecidas', texto: 'x', n: 2 }, () => undefined)

    expect(parecidas).toEqual([
      { titulo: 'a', texto: 'gancho a' },
      { titulo: 'b', texto: 'gancho b' }
    ])
    expect(montagens).toEqual(['v1'])
  })

  it('chave nova: responde com a anterior enquanto monta a nova, e troca quando fica pronta', async () => {
    let liberar: (ctx: ContextoBusca) => void = () => undefined
    const servico = criarServicoBusca(async (c) => (c.chave === 'v1' ? ctxCom(['a']) : new Promise<ContextoBusca>((r) => (liberar = r))))

    expect(await servico.executar({ ...cfg('v1'), op: 'aquecer' }, () => undefined)).toBe(1)
    // A v2 ainda está sendo montada: a resposta vem inteira da v1.
    expect(await servico.executar({ ...cfg('v2'), op: 'aquecer' }, () => undefined)).toBe(1)

    liberar(ctxCom(['a', 'b']))
    await new Promise((r) => setTimeout(r, 0))
    expect(await servico.executar({ ...cfg('v2'), op: 'aquecer' }, () => undefined)).toBe(2)
  })

  it('pasta nova espera a montagem dela (nunca responde com a busca de outra pasta)', async () => {
    const servico = criarServicoBusca(async (c) => (c.dir === 'C:/memorias' ? ctxCom(['a']) : ctxCom(['x', 'y', 'z'])))
    await servico.executar({ ...cfg('v1'), op: 'aquecer' }, () => undefined)
    expect(await servico.executar({ ...cfg('v9', 'D:/outra'), op: 'aquecer' }, () => undefined)).toBe(3)
  })

  it('falha na montagem chega como erro e o próximo pedido tenta de novo', async () => {
    let vez = 0
    const servico = criarServicoBusca(async () => {
      vez++
      if (vez === 1) throw new Error('disco ocupado')
      return ctxCom(['a'])
    })
    await expect(servico.executar({ ...cfg('v1'), op: 'aquecer' }, () => undefined)).rejects.toThrow(/disco ocupado/)
    expect(await servico.executar({ ...cfg('v1'), op: 'aquecer' }, () => undefined)).toBe(1)
  })
})
