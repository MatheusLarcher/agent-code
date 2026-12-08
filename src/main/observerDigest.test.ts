import { describe, expect, it } from 'vitest'
import { summarizeCall } from './observerDigest'

describe('resumo da chamada', () => {
  it('pega o alvo de cada ferramenta, não o conteúdo', () => {
    expect(summarizeCall('Bash', { command: 'npm test' })).toBe('npm test')
    expect(summarizeCall('Write', { file_path: 'C:/x/y.ts', content: 'SEGREDO' })).toBe('C:/x/y.ts')
    expect(summarizeCall('Grep', { pattern: 'foo' })).toBe('foo')
    expect(summarizeCall('Skill', { skill: '3d-print-modeling' })).toBe('3d-print-modeling')
  })

  it('nunca devolve conteúdo de arquivo editado', () => {
    const detail = summarizeCall('Edit', { file_path: 'a.ts', old_string: 'SEGREDO', new_string: 'SEGREDO2' })
    expect(detail).toBe('a.ts')
  })

  it('ferramenta desconhecida e input inválido não quebram', () => {
    expect(summarizeCall('Qualquer', null)).toBe('')
    expect(summarizeCall('Qualquer', { path: 'x' })).toBe('x')
  })
})
