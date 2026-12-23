import { describe, expect, it, vi } from 'vitest'
import { confirmarPasta } from './confirmarPasta'

const vazia = { total: 0, nomes: [], projetos: [], totalProjetos: 0 }

describe('confirmarPasta', () => {
  it('pasta vazia: usa sem perguntar', async () => {
    const confirmar = vi.fn(async () => false)
    expect(await confirmarPasta('/x', async () => vazia, confirmar)).toBe(true)
    expect(confirmar).not.toHaveBeenCalled()
  })

  it('com arquivos: mostra a pasta e o conteúdo, e respeita a resposta', async () => {
    const confirmar = vi.fn(async () => false)
    expect(await confirmarPasta('/x', async () => ({ ...vazia, total: 3, nomes: ['a', 'b'] }), confirmar)).toBe(false)
    expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ detail: '/x\n\na\nb\ne mais 1' }))
  })

  it('pasta que guarda outros projetos: avisa isso', async () => {
    const confirmar = vi.fn(async () => true)
    expect(await confirmarPasta('/x', async () => ({ total: 9, nomes: ['a'], projetos: ['a', 'b'], totalProjetos: 2 }), confirmar)).toBe(true)
    expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('2 projetos'), detail: '/x\n\na\nb' }))
  })

  it('não deu para ler: pergunta mesmo assim', async () => {
    const confirmar = vi.fn(async () => false)
    expect(await confirmarPasta('/x', async () => { throw new Error('EACCES') }, confirmar)).toBe(false)
    expect(confirmar).toHaveBeenCalledWith(expect.objectContaining({ detail: '/x' }))
  })
})
