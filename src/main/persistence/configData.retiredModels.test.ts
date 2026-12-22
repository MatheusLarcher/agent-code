import { describe, expect, it } from 'vitest'
import { defaultAppConfig, mergeAppConfig, normalizeAllowedAutoModels, parseStoredAppConfig } from './configData'

describe('lista do Automático com modelos aposentados', () => {
  it('GPT-5.6 salvo vira o substituto GPT-6, sem duplicar', () => {
    expect(normalizeAllowedAutoModels(['gpt-5.6-luna', 'gpt-5.6-terra', 'gpt-5.6-sol', 'claude-sonnet-5-6'])).toEqual([
      'gpt-6-luna',
      'gpt-6-sol',
      'claude-sonnet-5-6'
    ])
  })

  it('lista atual passa intacta', () => {
    expect(normalizeAllowedAutoModels(['gpt-6-astra', 'claude-opus-5-6'])).toEqual(['gpt-6-astra', 'claude-opus-5-6'])
  })

  it('Opus 5.5 e Sonnet 5.5 salvos viram os 5.6, sem duplicar', () => {
    expect(normalizeAllowedAutoModels(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5-6'])).toEqual([
      'claude-opus-5-6',
      'claude-sonnet-5-6'
    ])
  })
})

describe('observadores salvos com modelo aposentado', () => {
  it('memorista, PO e Scrum Master no Sonnet 5.5 passam ao 5.6 ao abrir e ao gravar', () => {
    const salva = JSON.stringify({
      memorista: { model: 'claude-sonnet-5-5' },
      board: { po: { model: 'claude-opus-5-5' }, scrumMaster: { model: 'claude-sonnet-5-5' } }
    })
    const lida = parseStoredAppConfig(salva)
    expect(lida.memorista.model).toBe('claude-sonnet-5-6')
    expect(lida.board.po.model).toBe('claude-opus-5-6')
    expect(lida.board.scrumMaster?.model).toBe('claude-sonnet-5-6')
    const gravada = mergeAppConfig(defaultAppConfig(), { memorista: { ...defaultAppConfig().memorista, model: 'claude-sonnet-5-5' } })
    expect(gravada.memorista.model).toBe('claude-sonnet-5-6')
  })
})
