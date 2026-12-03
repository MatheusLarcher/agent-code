import { describe, expect, it } from 'vitest'
import { HIDDEN_SECRET, SECRET_TOOL, hideSecretToolResult } from './secretTools'

describe('SECRET_TOOL', () => {
  it('casa as ferramentas que leem o cofre, com ou sem prefixo de servidor', () => {
    for (const name of ['memory_secret_get', 'mcp__memory__memory_secret_get', 'cofre_time_ler', 'mcp__2dev__cofre_time_ler', 'mcp__cofre__cofre_time_ler']) {
      expect(SECRET_TOOL.test(name), name).toBe(true)
    }
  })

  it('não casa ferramentas parecidas que não devolvem o segredo', () => {
    for (const name of ['mcp__2dev__cofre_time_listar', 'mcp__2dev__cofre_time_ler_x', 'xcofre_time_ler', 'memory_secret_get_meta', 'mcp__memory__memory_list', 'Read']) {
      expect(SECRET_TOOL.test(name), name).toBe(false)
    }
  })
})

describe('hideSecretToolResult', () => {
  const ler = { kind: 'tool-use', id: 't1', name: 'mcp__2dev__cofre_time_ler', input: { credencial: 'DW' }, result: { isError: false, text: 'valor-inventado' } }

  it('troca o resultado da leitura do cofre e mantém nome, entrada e o resto do resultado', () => {
    expect(hideSecretToolResult(ler)).toEqual({ ...ler, result: { isError: false, text: HIDDEN_SECRET } })
    expect(ler.result.text).toBe('valor-inventado')
  })

  it('devolve igual o que não é leitura do cofre com resultado', () => {
    const outra = { ...ler, name: 'Read' }
    const semResultado = { ...ler, result: undefined }
    const jaOculto = { ...ler, result: { isError: false, text: HIDDEN_SECRET } }
    for (const v of [outra, semResultado, jaOculto, null, 'texto', [ler], { kind: 'tool-result', name: 'cofre_time_ler' }]) {
      expect(hideSecretToolResult(v)).toBe(v)
    }
  })
})
