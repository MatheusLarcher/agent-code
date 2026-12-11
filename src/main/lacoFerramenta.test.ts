import { describe, expect, it } from 'vitest'
import { LACO_REPETICOES, LacoFerramenta, chaveChamada } from './lacoFerramenta'

const repetir = (l: LacoFerramenta, n: number, agente: string | null, tool: string, input: unknown): (string | null)[] =>
  Array.from({ length: n }, () => l.notar(agente, tool, input))

describe('LacoFerramenta', () => {
  it('7 chamadas iguais seguidas não avisam; a 8ª avisa, e a 9ª também', () => {
    const l = new LacoFerramenta()
    const avisos = repetir(l, 7, null, 'Bash', { command: 'ls' })
    expect(avisos.every((a) => a === null)).toBe(true)
    expect(l.notar(null, 'Bash', { command: 'ls' })).toMatch(/Bash 8 vezes seguidas/)
    expect(l.notar(null, 'Bash', { command: 'ls' })).toMatch(/9 vezes/)
    expect(LACO_REPETICOES).toBe(8)
  })

  it('entrada diferente zera a contagem', () => {
    const l = new LacoFerramenta()
    repetir(l, 7, null, 'Read', { file_path: 'a.ts' })
    expect(l.notar(null, 'Read', { file_path: 'b.ts' })).toBeNull()
    expect(repetir(l, 7, null, 'Read', { file_path: 'a.ts' }).every((a) => a === null)).toBe(true)
  })

  it('outra ferramenta com a mesma entrada também zera', () => {
    const l = new LacoFerramenta()
    repetir(l, 7, null, 'Grep', { pattern: 'x' })
    expect(l.notar(null, 'Glob', { pattern: 'x' })).toBeNull()
    expect(l.notar(null, 'Grep', { pattern: 'x' })).toBeNull()
  })

  it('conta por agente: o subagente em laço não soma com o principal', () => {
    const l = new LacoFerramenta()
    for (let i = 0; i < 7; i++) {
      expect(l.notar('sub-1', 'TaskOutput', { task_id: 't1' })).toBeNull()
      expect(l.notar(null, 'Bash', { command: 'git status' })).toBeNull()
    }
    expect(l.notar('sub-1', 'TaskOutput', { task_id: 't1' })).toMatch(/TaskOutput 8 vezes/)
    expect(l.notar('sub-2', 'TaskOutput', { task_id: 't1' })).toBeNull()
  })

  it('a ordem das chaves da entrada não muda a chamada', () => {
    expect(chaveChamada('Bash', { a: 1, b: { c: 2, d: 3 } })).toBe(chaveChamada('Bash', { b: { d: 3, c: 2 }, a: 1 }))
    expect(chaveChamada('Bash', { a: 1 })).not.toBe(chaveChamada('Bash', { a: 2 }))
  })
})
