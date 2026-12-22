import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../../shared/ipc'
import {
  defaultAppConfig,
  mergeAppConfig,
  normalizeAllowedAutoModels,
  normalizeMemorySelector,
  normalizeSkillOverrides,
  parseStoredAppConfig
} from './configData'

describe('configuração persistida', () => {
  it('mantém o cofre DESLIGADO por padrão e preserva a ativação explícita', () => {
    // Ligado, as senhas guardadas vão em texto puro no prompt e chegam ao
    // provedor. Isso não pode ser o padrão — só acontece se o usuário marcar.
    expect(defaultAppConfig().secretVaultEnabled).toBe(false)
    expect(parseStoredAppConfig('{}').secretVaultEnabled).toBe(false)
    const enabled = mergeAppConfig(defaultAppConfig(), { secretVaultEnabled: true })
    expect(parseStoredAppConfig(JSON.stringify(enabled)).secretVaultEnabled).toBe(true)
    expect(mergeAppConfig(enabled, { skipPermissions: true }).secretVaultEnabled).toBe(true)
    expect(() => mergeAppConfig(enabled, { secretVaultEnabled: 'true' })).toThrow()
  })

  it('config antiga com o bloco do vigia (removido) carrega e descarta a chave', () => {
    const cfg = parseStoredAppConfig(JSON.stringify({ vigia: { enabled: true, model: 'claude-haiku-5-5' } }))
    expect(cfg).not.toHaveProperty('vigia')
    expect(mergeAppConfig(defaultAppConfig(), { vigia: { enabled: false } })).not.toHaveProperty('vigia')
  })

  it('suporte remoto vem ligado e a chave da equipe antiga é descartada sem derrubar a config', () => {
    expect(defaultAppConfig().suporteRemotoEnabled).toBe(true)
    const cfg = parseStoredAppConfig(JSON.stringify({ suporteRemotoChave: 'antiga', suporteRemotoTecnico: 'Ana' }))
    expect(cfg).not.toHaveProperty('suporteRemotoChave')
    expect(cfg.suporteRemotoTecnico).toBe('Ana')
    expect(mergeAppConfig(defaultAppConfig(), { suporteRemotoChave: 'x' })).not.toHaveProperty('suporteRemotoChave')
  })

  it('mantém o TypeSafe DESLIGADO por padrão e faz merge profundo do bloco', () => {
    // Serviço externo e pago, com chave do usuário: não pode ligar sozinho.
    expect(defaultAppConfig().typesafe).toEqual({
      enabled: false,
      apiKey: '',
      minConfidence: 0.2,
      allowedAutoModels: []
    })
    expect(parseStoredAppConfig('{}').typesafe.enabled).toBe(false)

    // Gravar só o interruptor não pode apagar a chave (armadilha do spread raso).
    const comChave = mergeAppConfig(defaultAppConfig(), { typesafe: { apiKey: 'ts-key' } })
    expect(mergeAppConfig(comChave, { typesafe: { enabled: true } }).typesafe).toEqual({
      enabled: true,
      apiKey: 'ts-key',
      minConfidence: 0.2,
      allowedAutoModels: []
    })

    // Limiar fora de 0..1 não significa nada: ou cala o serviço, ou aceita chute.
    expect(() => mergeAppConfig(defaultAppConfig(), { typesafe: { minConfidence: 1.5 } })).toThrow()
    expect(() => mergeAppConfig(defaultAppConfig(), { typesafe: { enabled: 'sim' } })).toThrow()
  })

  it('TypeSafe: lista do Automático normalizada campo a campo, e o padrão nunca é compartilhado', () => {
    expect(normalizeAllowedAutoModels(['claude-sonnet-5-6', 'claude-opus-5-6'])).toEqual(['claude-sonnet-5-6', 'claude-opus-5-6'])
    expect(normalizeAllowedAutoModels(['claude-sonnet-5-6', 'claude-sonnet-5-6'])).toEqual(['claude-sonnet-5-6'])
    expect(normalizeAllowedAutoModels([])).toEqual([])
    for (const invalido of [undefined, null, 'claude-sonnet-5-6', 42, { a: 1 }, [1], ['claude-sonnet-5-6', 2], ['  ']]) {
      expect(normalizeAllowedAutoModels(invalido), JSON.stringify(invalido)).toEqual([])
    }

    // Merge pelo bloco preserva a lista ao gravar só o interruptor.
    const comLista = mergeAppConfig(defaultAppConfig(), { typesafe: { allowedAutoModels: ['claude-sonnet-5-6'] } })
    expect(mergeAppConfig(comLista, { typesafe: { enabled: true } }).typesafe.allowedAutoModels).toEqual(['claude-sonnet-5-6'])
    // Na fronteira (IPC), item que não é texto continua sendo recusado.
    expect(() => mergeAppConfig(defaultAppConfig(), { typesafe: { allowedAutoModels: [1] } })).toThrow()

    // Mexer na lista de um default não mexe no DEFAULT_CONFIG nem no próximo default.
    defaultAppConfig().typesafe.allowedAutoModels.push('mutado')
    expect(DEFAULT_CONFIG.typesafe.allowedAutoModels).toEqual([])
    expect(defaultAppConfig().typesafe.allowedAutoModels).toEqual([])
  })

  it('planejamento: Automático nas duas dimensões por padrão, merge por campo', () => {
    expect(defaultAppConfig().planning).toEqual({ model: 'auto', effort: 'auto' })
    expect(parseStoredAppConfig('{}').planning).toEqual({ model: 'auto', effort: 'auto' })
    // O sentinel do esforço é valor válido, não corrupção.
    expect(mergeAppConfig(defaultAppConfig(), { planning: { model: 'claude-sonnet-5-6', effort: 'auto' } }).planning).toEqual({
      model: 'claude-sonnet-5-6',
      effort: 'auto'
    })

    // Gravar só o modelo não pode apagar o esforço (armadilha do spread raso).
    const comEsforco = mergeAppConfig(defaultAppConfig(), { planning: { effort: 'xhigh' } })
    expect(mergeAppConfig(comEsforco, { planning: { model: 'claude-fable-5-2' } }).planning).toEqual({
      model: 'claude-fable-5-2',
      effort: 'xhigh'
    })
    // O default nunca é o objeto compartilhado: mexer num não mexe no outro.
    expect(defaultAppConfig().planning).not.toBe(defaultAppConfig().planning)
  })

  it('planejamento: modelo fora de PLANNING_MODELS ou esforço fora de EFFORT_LEVELS volta ao padrão', () => {
    const atual = mergeAppConfig(defaultAppConfig(), { planning: { model: 'claude-sonnet-5-6', effort: 'high' } })

    expect(mergeAppConfig(atual, { planning: { model: 'claude-opus-4-1' } }).planning).toEqual({
      model: 'auto',
      effort: 'high'
    })
    expect(mergeAppConfig(atual, { planning: { effort: 'ultra' } }).planning).toEqual({
      model: 'claude-sonnet-5-6',
      effort: 'auto'
    })
    // Tipo errado também normaliza em vez de lançar: cada campo é aplicado
    // sozinho no boot, e lançar ali derrubaria a abertura do app.
    expect(mergeAppConfig(atual, { planning: { model: 42, effort: null } }).planning).toEqual({
      model: 'auto',
      effort: 'auto'
    })
    expect(parseStoredAppConfig(JSON.stringify({ planning: { model: 'gpt-x', effort: 'max' } })).planning).toEqual({
      model: 'auto',
      effort: 'max'
    })
    // Chave desconhecida dentro do bloco continua sendo corrupção.
    expect(() => mergeAppConfig(atual, { planning: { temperatura: 1 } })).toThrow()
  })

  it('handoff: leitura guiada DESLIGADA por padrão; merge por campo', () => {
    expect(defaultAppConfig().handoff).toEqual({ leituraGuiada: false })
    // Config antiga, gravada antes dos interruptores: cai no padrão.
    expect(parseStoredAppConfig('{}').handoff).toEqual({ leituraGuiada: false })
    // Config salva com ativação explícita não é sobrescrita pelo novo padrão.
    expect(parseStoredAppConfig(JSON.stringify({ handoff: { leituraGuiada: true } })).handoff).toEqual({ leituraGuiada: true })
    expect(mergeAppConfig(defaultAppConfig(), { handoff: { leituraGuiada: true } }).handoff).toEqual({ leituraGuiada: true })
    expect(defaultAppConfig().handoff).not.toBe(defaultAppConfig().handoff)
    expect(() => mergeAppConfig(defaultAppConfig(), { handoff: { leituraGuiada: 'sim' } })).toThrow()
    expect(() => mergeAppConfig(defaultAppConfig(), { handoff: { outro: true } })).toThrow()
  })

  it('config antiga com handoff.ciclo (interruptor removido) carrega SEM cair no padrão: o ciclo é descartado, o resto fica', () => {
    const antiga = JSON.stringify({ skipPermissions: true, handoff: { ciclo: true, leituraGuiada: true } })
    const cfg = parseStoredAppConfig(antiga)
    expect(cfg.skipPermissions).toBe(true)
    expect(cfg.handoff).toEqual({ leituraGuiada: true })
    expect('ciclo' in cfg.handoff).toBe(false)
    // Patch antigo (renderer de outra versão) também não derruba a gravação.
    expect(mergeAppConfig(defaultAppConfig(), { handoff: { ciclo: false, leituraGuiada: true } }).handoff).toEqual({ leituraGuiada: true })
  })

  it('catálogo de skills: em níveis SEMPRE desligado (saiu da tela); ajustes por skill validados e com merge por campo', () => {
    expect(defaultAppConfig().skillCatalog).toEqual({ tiered: false, overrides: {}, categorias: [] })
    expect(parseStoredAppConfig('{}').skillCatalog).toEqual({ tiered: false, overrides: {}, categorias: [] })
    // Guardado ligado (config de antes) ou pedido por um patch: lido como desligado, sem erro.
    expect(parseStoredAppConfig(JSON.stringify({ skillCatalog: { tiered: true } })).skillCatalog.tiered).toBe(false)
    const ligado = mergeAppConfig(defaultAppConfig(), { skillCatalog: { tiered: true } })
    expect(ligado.skillCatalog.tiered).toBe(false)
    const ajustado = mergeAppConfig(ligado, { skillCatalog: { overrides: { brag: { tier: 'medium', category: 'Vídeo e mídia' } } } })
    expect(ajustado.skillCatalog).toEqual({ tiered: false, overrides: { brag: { tier: 'medium', category: 'Vídeo e mídia' } }, categorias: [] })
    expect(() => mergeAppConfig(defaultAppConfig(), { skillCatalog: { overrides: { brag: { tier: 'altíssima', category: 'Outras' } } } })).toThrow()
    // Categoria criada pelo usuário vale (02/12); vazia não.
    expect(() => mergeAppConfig(defaultAppConfig(), { skillCatalog: { overrides: { brag: { tier: 'low', category: ' ' } } } })).toThrow()
    const criada = mergeAppConfig(defaultAppConfig(), { skillCatalog: { categorias: ['Revisão de código', 'revisão de código', 'Frontend'] } })
    expect(criada.skillCatalog.categorias).toEqual(['Revisão de código'])
    expect(defaultAppConfig().skillCatalog).not.toBe(defaultAppConfig().skillCatalog)
  })

  it('ajuste salvo com o nome antigo do nível alto ("critical") vira "high" em vez de sumir', () => {
    expect(
      normalizeSkillOverrides({ brag: { tier: 'critical', category: 'Vídeo e mídia' }, x: { tier: 'altíssima', category: 'Outras' } })
    ).toEqual({ brag: { tier: 'high', category: 'Vídeo e mídia' } })
  })

  it('preenche campos ausentes e faz merge profundo dos grupos', () => {
    const parsed = parseStoredAppConfig(
      JSON.stringify({
        voice: { speed: 1.25 },
        localSpeech: { model: 'modelo' },
        ollama: { enabled: true }
      })
    )
    expect(parsed.voice).toEqual({ engine: 'offline', openaiVoice: 'marin', openaiKey: '', voice: 'pf_dora', speed: 1.25, whisperModel: 'turbo-q8' })
    expect(parsed.localSpeech.model).toBe('modelo')
    expect(parsed.ollama).toEqual({ enabled: true, apiKey: '' })
    // Config de antes da DeepSeek: o grupo nasce desligado.
    expect(parsed.deepseek).toEqual({ enabled: false, apiKey: '' })
  })

  it('DeepSeek: merge profundo, gravar o interruptor não apaga a chave', () => {
    const comChave = mergeAppConfig(defaultAppConfig(), { deepseek: { apiKey: 'chave-falsa' } })
    expect(mergeAppConfig(comChave, { deepseek: { enabled: true } }).deepseek).toEqual({ enabled: true, apiKey: 'chave-falsa' })
    expect(() => mergeAppConfig(defaultAppConfig(), { deepseek: { enabled: 'sim' } })).toThrow()
    expect(() => mergeAppConfig(defaultAppConfig(), { deepseek: { model: 'x' } })).toThrow()
  })

  it('rejeita tipos inválidos em vez de transformar corrupção em defaults', () => {
    expect(() => parseStoredAppConfig('{')).toThrow('não é um JSON válido')
    expect(() => parseStoredAppConfig(JSON.stringify({ remoteEnabled: 'sim' }))).toThrow(
      'Configuração do Agent Code inválida'
    )
  })

  it('não altera o snapshot anterior quando o patch é inválido', () => {
    const current = defaultAppConfig()
    expect(() => mergeAppConfig(current, { voice: { speed: -1 } })).toThrow()
    expect(current).toEqual(defaultAppConfig())
  })

  it('migra a voz da OpenAI: chave descartada, voz antiga → pf_dora, cloud → whisper', () => {
    const parsed = parseStoredAppConfig(
      JSON.stringify({ openai: { apiKey: 'sk-velha', voice: 'nova', speed: 1.5 }, transcribeEngine: 'cloud' })
    )
    expect(parsed).not.toHaveProperty('openai')
    expect(JSON.stringify(parsed)).not.toContain('sk-velha')
    expect(parsed.voice).toEqual({ engine: 'offline', openaiVoice: 'marin', openaiKey: '', voice: 'pf_dora', speed: 1.5, whisperModel: 'turbo-q8' })
    expect(parsed.transcribeEngine).toBe('whisper')
    // Campos gravados um a um (KV) também passam pelo merge.
    const atual = defaultAppConfig()
    expect(mergeAppConfig(atual, { transcribeEngine: 'cloud' }).transcribeEngine).toBe('whisper')
    expect(mergeAppConfig(atual, { voice: { voice: 'alloy' } }).voice.voice).toBe('pf_dora')
    expect(mergeAppConfig(atual, { voice: { voice: 'pm_santa', speed: 9 } }).voice).toEqual({ engine: 'offline', openaiVoice: 'marin', openaiKey: '', voice: 'pm_santa', speed: 2, whisperModel: 'turbo-q8' })
    expect(mergeAppConfig(atual, { transcribeEngine: 'local' }).transcribeEngine).toBe('local')
  })

  it('padrão: pf_dora, velocidade 1, ditado com Whisper local large-v3-turbo', () => {
    const d = defaultAppConfig()
    expect(d.voice).toEqual({ engine: 'offline', openaiVoice: 'marin', openaiKey: '', voice: 'pf_dora', speed: 1, whisperModel: 'turbo-q8' })
    expect(d.transcribeEngine).toBe('whisper')
  })

  it('Scrum Master: ligado e Sonnet 5.6 por padrão; "pode parar" SEMPRE desligado (saiu da tela); merge aninhado não apaga o modelo', () => {
    const padrao = { enabled: true, model: 'claude-sonnet-5-6', podeParar: false }
    expect(defaultAppConfig().board.scrumMaster).toEqual(padrao)
    // Guardado ligado (config de antes) ou pedido por um patch: lido como desligado, sem erro.
    expect(parseStoredAppConfig(JSON.stringify({ board: { scrumMaster: { podeParar: true } } })).board.scrumMaster).toEqual(padrao)
    expect(mergeAppConfig(defaultAppConfig(), { board: { scrumMaster: { podeParar: true } } }).board.scrumMaster?.podeParar).toBe(false)
    // Um merge qualquer também desliga o que veio ligado em memória.
    const antiga = { ...defaultAppConfig(), board: { ...defaultAppConfig().board, scrumMaster: { ...padrao, podeParar: true } } }
    expect(mergeAppConfig(antiga, { board: { po: { enabled: false } } }).board.scrumMaster?.podeParar).toBe(false)
    // Config antiga, sem o bloco: cai no padrão.
    expect(parseStoredAppConfig('{}').board.scrumMaster).toEqual(padrao)
    expect(parseStoredAppConfig(JSON.stringify({ board: { requirePlan: false } })).board.scrumMaster).toEqual(padrao)
    // O padrão nunca é compartilhado com DEFAULT_CONFIG.
    expect(defaultAppConfig().board.scrumMaster).not.toBe(DEFAULT_CONFIG.board.scrumMaster)

    const comModelo = mergeAppConfig(defaultAppConfig(), { board: { scrumMaster: { model: 'claude-haiku-5-5' } } })
    const desligado = mergeAppConfig(comModelo, { board: { scrumMaster: { enabled: false } } })
    expect(desligado.board.scrumMaster).toEqual({ enabled: false, model: 'claude-haiku-5-5', podeParar: false })
    // Gravar o PO não mexe no SM, e vice-versa.
    expect(mergeAppConfig(desligado, { board: { po: { enabled: false } } }).board.scrumMaster).toEqual(desligado.board.scrumMaster)
    expect(mergeAppConfig(desligado, { board: { scrumMaster: { podeParar: false } } }).board.po).toEqual(desligado.board.po)
    // Persistido e relido.
    expect(parseStoredAppConfig(JSON.stringify(desligado)).board.scrumMaster).toEqual(desligado.board.scrumMaster)

    expect(() => mergeAppConfig(defaultAppConfig(), { board: { scrumMaster: { enabled: 'sim' } } })).toThrow()
    expect(() => mergeAppConfig(defaultAppConfig(), { board: { scrumMaster: { model: '' } } })).toThrow()
    expect(() => mergeAppConfig(defaultAppConfig(), { board: { scrumMaster: { limite: 3 } } })).toThrow()
  })

  it('modelo do Whisper: small é aceito; desconhecido ou de tipo errado volta a turbo-q8', () => {
    const atual = defaultAppConfig()
    expect(mergeAppConfig(atual, { voice: { whisperModel: 'small-fp32' } }).voice.whisperModel).toBe('small-fp32')
    expect(mergeAppConfig(atual, { voice: { whisperModel: 'large-v9' } }).voice.whisperModel).toBe('turbo-q8')
    expect(mergeAppConfig(atual, { voice: { whisperModel: 42 } }).voice.whisperModel).toBe('turbo-q8')
    const small = mergeAppConfig(atual, { voice: { whisperModel: 'small-fp32' } })
    // Gravar só a velocidade não apaga a escolha do modelo (merge aninhado).
    expect(mergeAppConfig(small, { voice: { speed: 1.25 } }).voice.whisperModel).toBe('small-fp32')
  })

  it('seletor de memória: Haiku por padrão; "typesafe" é aceito; o resto volta a "haiku"', () => {
    expect(DEFAULT_CONFIG.memorySelector).toBe('haiku')
    expect(defaultAppConfig().memorySelector).toBe('haiku')
    expect(parseStoredAppConfig('{}').memorySelector).toBe('haiku')
    const ts = mergeAppConfig(defaultAppConfig(), { memorySelector: 'typesafe' })
    expect(ts.memorySelector).toBe('typesafe')
    expect(parseStoredAppConfig(JSON.stringify(ts)).memorySelector).toBe('typesafe')
    // Gravar outro campo não desfaz a escolha.
    expect(mergeAppConfig(ts, { skipPermissions: true }).memorySelector).toBe('typesafe')
    expect(mergeAppConfig(ts, { memorySelector: 'gpt' }).memorySelector).toBe('haiku')
    expect(mergeAppConfig(ts, { memorySelector: 1 }).memorySelector).toBe('haiku')
    expect(normalizeMemorySelector(null)).toBe('haiku')
  })
})
