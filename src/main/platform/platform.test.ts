import { describe, expect, it } from 'vitest'
import { capacidadesDoSistema, plataforma, sistemaDe } from './index'

describe('sistemaDe', () => {
  it('win32 → windows, darwin → mac, linux e outros Unix → linux', () => {
    expect(sistemaDe('win32')).toBe('windows')
    expect(sistemaDe('darwin')).toBe('mac')
    expect(sistemaDe('linux')).toBe('linux')
    expect(sistemaDe('freebsd')).toBe('linux')
  })
})

describe('capacidadesDoSistema', () => {
  it('Windows: tudo como antes (controle de janelas, troca rápida, WMI, UAC, atualização)', () => {
    expect(capacidadesDoSistema('win32')).toEqual({
      sistema: 'windows',
      controleJanelas: true,
      trocaRapidaAtualizacao: true,
      brilhoTela: 'wmi',
      elevacao: 'uac',
      atualizacaoAutomatica: true
    })
  })

  it('Linux (fase 1): sem controle de janelas nem troca rápida; brilho por sysfs; polkit; atualização automática', () => {
    expect(capacidadesDoSistema('linux')).toEqual({
      sistema: 'linux',
      controleJanelas: false,
      trocaRapidaAtualizacao: false,
      brilhoTela: 'sysfs',
      elevacao: 'polkit',
      atualizacaoAutomatica: true
    })
  })

  it('Mac: nada novo; atualização continua manual e sem elevação', () => {
    expect(capacidadesDoSistema('darwin')).toEqual({
      sistema: 'mac',
      controleJanelas: false,
      trocaRapidaAtualizacao: false,
      brilhoTela: 'nenhum',
      elevacao: 'nenhuma',
      atualizacaoAutomatica: false
    })
  })
})

describe('plataforma()', () => {
  it('com argumento calcula para o sistema pedido; sem argumento usa o processo e guarda', () => {
    expect(plataforma('linux').sistema).toBe('linux')
    const a = plataforma()
    expect(a).toBe(plataforma())
    expect(a.sistema).toBe(sistemaDe(process.platform))
  })
})
