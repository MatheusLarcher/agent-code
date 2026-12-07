import { afterEach, describe, expect, it } from 'vitest'
import { abaAtiva, alternarAba, lerAbas, gravarAbas, moverAba, PAINEL_PADRAO } from './modelo'

afterEach(() => localStorage.clear())

describe('painel da direita configurável', () => {
  it('padrão: Quadro, Preview, Memórias, Skillado (Scrum desligado)', () => {
    expect(PAINEL_PADRAO).toEqual(['board', 'preview', 'memorias', 'skillado'])
    expect(lerAbas()).toEqual(PAINEL_PADRAO)
  })
  it('grava e lê; ignora id desconhecido e repetido', () => {
    gravarAbas(['scrum', 'board'])
    expect(lerAbas()).toEqual(['scrum', 'board'])
    localStorage.setItem('agentcode.painelDireito', JSON.stringify(['board', 'xyz', 'board']))
    expect(lerAbas()).toEqual(['board'])
    localStorage.setItem('agentcode.painelDireito', '{x')
    expect(lerAbas()).toEqual(PAINEL_PADRAO)
  })
  it('liga/desliga sem deixar zero painéis', () => {
    expect(alternarAba(['board', 'preview'], 'scrum')).toEqual(['board', 'preview', 'scrum'])
    expect(alternarAba(['board', 'preview'], 'preview')).toEqual(['board'])
    expect(alternarAba(['board'], 'board')).toEqual(['board'])
  })
  it('muda a ordem para cima e para baixo, sem sair das pontas', () => {
    expect(moverAba(['board', 'preview', 'skillado'], 'skillado', -1)).toEqual(['board', 'skillado', 'preview'])
    expect(moverAba(['board', 'preview'], 'board', -1)).toEqual(['board', 'preview'])
  })
  it('aba ativa desligada: a primeira ligada', () => {
    expect(abaAtiva(['preview', 'board'], 'scrum')).toBe('preview')
    expect(abaAtiva(['preview', 'board'], 'board')).toBe('board')
  })
})
