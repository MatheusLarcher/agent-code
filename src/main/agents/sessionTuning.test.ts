import { describe, expect, it } from 'vitest'
import { autoCompactEnv, autoCompactWindowFor } from './sessionTuning'

describe('autoCompactWindowFor — quando a conversa compacta', () => {
  it('modelo de 1M: janela 520k, o CLI desconta 20k e dispara em 500k', () => {
    expect(autoCompactWindowFor(1_000_000)).toBe(520_000)
    expect(autoCompactWindowFor(1_048_576)).toBe(520_000)
  })

  it('modelo menor: o próprio limite', () => {
    expect(autoCompactWindowFor(200_000)).toBe(200_000)
    expect(autoCompactWindowFor(262_144)).toBe(262_144)
  })
})

describe('autoCompactEnv', () => {
  it('sem modelo: nada (o CLI decide)', () => {
    expect(autoCompactEnv(undefined)).toEqual({})
    expect(autoCompactEnv('  ')).toEqual({})
  })

  it('com modelo: a janela pelo limite dele', () => {
    expect(autoCompactEnv('claude-opus-5-5')).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '520000' })
    expect(autoCompactEnv('modelo-desconhecido')).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' })
  })
})
