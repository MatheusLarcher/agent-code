import { afterEach, describe, expect, it } from 'vitest'
import { abaAtiva, alternarAba, lerAbas, gravarAbas, moverAba, PAINEL_PADRAO } from './modelo'

afterEach(() => localStorage.clear())

describe('painel da direita configurável', () => {
  it('padrão: Preview, Memórias, Skillado (Scrum desligado; o Quadro é aba própria)', () => {
    expect(PAINEL_PADRAO).toEqual(['preview', 'memorias', 'skillado'])
    expect(lerAbas()).toEqual(PAINEL_PADRAO)
  })
  it('grava e lê; ignora id desconhecido e repetido', () => {
    gravarAbas(['scrum', 'arquivos'])
    expect(lerAbas()).toEqual(['scrum', 'arquivos'])
    localStorage.setItem('agentcode.painelDireito', JSON.stringify(['arquivos', 'xyz', 'arquivos']))
    expect(lerAbas()).toEqual(['arquivos'])
    localStorage.setItem('agentcode.painelDireito', '{x')
    expect(lerAbas()).toEqual(PAINEL_PADRAO)
  })
  it('liga/desliga sem deixar zero painéis', () => {
    expect(alternarAba(['arquivos', 'preview'], 'scrum')).toEqual(['arquivos', 'preview', 'scrum'])
    expect(alternarAba(['arquivos', 'preview'], 'preview')).toEqual(['arquivos'])
    expect(alternarAba(['arquivos'], 'arquivos')).toEqual(['arquivos'])
  })
  it('muda a ordem para cima e para baixo, sem sair das pontas', () => {
    expect(moverAba(['arquivos', 'preview', 'skillado'], 'skillado', -1)).toEqual(['arquivos', 'skillado', 'preview'])
    expect(moverAba(['arquivos', 'preview'], 'arquivos', -1)).toEqual(['arquivos', 'preview'])
  })
  it('aba ativa desligada: a primeira ligada', () => {
    expect(abaAtiva(['preview', 'arquivos'], 'scrum')).toBe('preview')
    expect(abaAtiva(['preview', 'arquivos'], 'arquivos')).toBe('arquivos')
  })
})
