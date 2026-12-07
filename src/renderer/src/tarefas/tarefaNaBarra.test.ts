import { afterEach, describe, expect, it } from 'vitest'
import type { Conversation } from '../types'
import { marcarTarefaVista, passosConcluidos, tarefaNaoLida } from './tarefaNaBarra'

const t = { nome: 'L', slug: 'l', branch: 'tarefa/l', pasta: 'x', base: 'main', criadaEm: 0 }
const conv = (over: Partial<Conversation> = {}) => ({ id: 'c1', cwd: 'C:/p', tarefa: t, updatedAt: 100, messages: [], ...over }) as unknown as Conversation
const plano = (...st: ('pending' | 'in_progress' | 'completed')[]) => ({ active: true, items: st.map((s, i) => ({ content: `p${i}`, status: s, activeForm: '' })) })
afterEach(() => localStorage.clear())

describe('tarefa na barra', () => {
  it('passos concluídos: a última conversa da tarefa tem lista toda marcada', () => {
    expect(passosConcluidos([conv({ todoPlan: plano('completed', 'completed') })])).toBe(true)
    expect(passosConcluidos([conv({ todoPlan: plano('completed', 'pending') })])).toBe(false)
    expect(passosConcluidos([conv()])).toBe(false)
    // vale a conversa mais recente da tarefa
    expect(passosConcluidos([conv({ id: 'a', updatedAt: 1, todoPlan: plano('completed') }), conv({ id: 'b', updatedAt: 9, todoPlan: plano('pending') })])).toBe(false)
  })

  it('não lida: mudou depois da última vez que você abriu; nunca vista conta como vista', () => {
    expect(tarefaNaoLida('C:/p', t, [conv()], null)).toBe(false)
    marcarTarefaVista('C:/p', t, [conv({ updatedAt: 100 })])
    expect(tarefaNaoLida('C:/p', t, [conv({ updatedAt: 100 })], null)).toBe(false)
    expect(tarefaNaoLida('C:/p', t, [conv({ updatedAt: 200 })], null)).toBe(true)
  })

  it('a tarefa aberta agora nunca fica em negrito', () => {
    marcarTarefaVista('C:/p', t, [conv({ updatedAt: 100 })])
    expect(tarefaNaoLida('C:/p', t, [conv({ updatedAt: 200 })], 'c1')).toBe(false)
  })
})
