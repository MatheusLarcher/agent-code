import { describe, expect, it } from 'vitest'
import { autoCompactEnv, autoCompactWindowFor, compactarEm, idleCompactAt, pluginsDesligados, toolSearchEnv } from './sessionTuning'

describe('autoCompactWindowFor — quando a conversa compacta', () => {
  it('modelo de 1M: janela 260k por padrão: o app compacta parado em 200k, o CLI só em 240k', () => {
    expect(autoCompactWindowFor(1_000_000)).toBe(260_000)
    expect(autoCompactWindowFor(1_048_576)).toBe(260_000)
  })

  it('modelo de 1M com valor configurado: o valor mais a margem do CLI', () => {
    expect(autoCompactWindowFor(1_000_000, 300_000)).toBe(360_000)
  })

  it('modelo menor: o próprio limite', () => {
    expect(autoCompactWindowFor(200_000)).toBe(200_000)
    expect(autoCompactWindowFor(262_144)).toBe(262_144)
  })
})

describe('compactarEm — o limiar escolhido pelo usuário', () => {
  it('valor inválido volta ao padrão de 200k e nunca desliga a compactação', () => {
    for (const ruim of ['x', '', undefined, null, -1, 0, 99_999, 500_001, 900_000, 150_000.5, Number.NaN]) {
      expect(compactarEm(ruim)).toBe(200_000)
    }
  })

  it('valor inteiro entre 100k e 500k vale, como número ou como texto', () => {
    expect(compactarEm(300_000)).toBe(300_000)
    expect(compactarEm('300000')).toBe(300_000)
    expect(compactarEm(100_000)).toBe(100_000)
    expect(compactarEm(500_000)).toBe(500_000)
  })
})

describe('autoCompactEnv', () => {
  it('sem modelo: nada (o CLI decide)', () => {
    expect(autoCompactEnv(undefined)).toEqual({})
    expect(autoCompactEnv('  ')).toEqual({})
  })

  it('com modelo: a janela pelo limite dele', () => {
    expect(autoCompactEnv('claude-opus-5-5')).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '260000' })
    expect(autoCompactEnv('claude-opus-5-5', 300_000)).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '360000' })
    expect(autoCompactEnv('modelo-desconhecido')).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' })
  })

  it('conversa que o app compacta parada: o CLI só entra bem acima do limiar (a ~387k)', () => {
    expect(autoCompactEnv('claude-opus-5-5', undefined, true)).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '420000' })
    expect(autoCompactEnv('claude-opus-5-5', 300_000, true)).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '520000' })
    // Modelo menor: o próprio limite, folga nenhuma a somar.
    expect(autoCompactEnv('modelo-desconhecido', undefined, true)).toEqual({ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' })
  })
})

describe('toolSearchEnv — busca de ferramentas sob demanda (experimento, desligada por padrão)', () => {
  it('sem pedido do usuário: nada, o CLI segue no modo automático dele', () => {
    expect(toolSearchEnv(undefined, 'anthropic')).toEqual({})
    expect(toolSearchEnv('0', 'anthropic')).toEqual({})
    expect(toolSearchEnv('', 'anthropic')).toEqual({})
  })

  it('com AGENTCODE_TOOL_SEARCH=1 liga só na rota Anthropic', () => {
    expect(toolSearchEnv('1', 'anthropic')).toEqual({ ENABLE_TOOL_SEARCH: 'true' })
    expect(toolSearchEnv('1', 'outro')).toEqual({})
  })
})

describe('pluginsDesligados — o que o app desliga nas sessões dele', () => {
  it('sempre desliga o superpowers; o Ponytail fica ligado por padrão', () => {
    expect(pluginsDesligados(true)).toEqual({ 'superpowers@superpowers-marketplace': false })
    expect(pluginsDesligados(undefined)).toEqual({ 'superpowers@superpowers-marketplace': false })
  })

  it('com o Ponytail desligado nas Configurações, entra na lista', () => {
    expect(pluginsDesligados(false)).toEqual({ 'superpowers@superpowers-marketplace': false, 'ponytail@ponytail': false })
  })
})

describe('idleCompactAt — quando o app compacta a conversa parada', () => {
  it('modelo de 1M: no limiar escolhido', () => {
    expect(idleCompactAt(1_000_000)).toBe(200_000)
    expect(idleCompactAt(1_000_000, 300_000)).toBe(300_000)
  })

  it('modelo menor: a folga abaixo de onde o CLI dispara', () => {
    expect(idleCompactAt(200_000)).toBe(140_000)
  })
})
