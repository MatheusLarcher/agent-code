// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pastaDoAgente } from './pastaDoAgente'

const existe = (pastas: string[]) => async (p: string) => pastas.includes(p)

describe('pastaDoAgente', () => {
  it('a pasta da tarefa quando existe', async () => {
    expect(await pastaDoAgente('C:/p.tarefas/a', 'C:/p', existe(['C:/p.tarefas/a', 'C:/p']))).toEqual({ pasta: 'C:/p.tarefas/a', caiuNoProjeto: false })
  })
  it('pasta da tarefa sumiu (apagada ou outro PC): a do projeto', async () => {
    expect(await pastaDoAgente('C:/p.tarefas/a', 'C:/p', existe(['C:/p']))).toEqual({ pasta: 'C:/p', caiuNoProjeto: true })
  })
  it('conversa sem tarefa: a pasta de sempre, mesmo se não existir (o erro de sempre)', async () => {
    expect(await pastaDoAgente('C:/p', undefined, existe([]))).toEqual({ pasta: 'C:/p', caiuNoProjeto: false })
  })
})
