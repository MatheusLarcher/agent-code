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

  it('Linux sem KDE: sem controle de janelas nem troca rápida; brilho por sysfs; polkit; atualização automática', () => {
    const esperado = {
      sistema: 'linux',
      controleJanelas: false,
      trocaRapidaAtualizacao: false,
      brilhoTela: 'sysfs',
      elevacao: 'polkit',
      atualizacaoAutomatica: true
    }
    expect(capacidadesDoSistema('linux')).toEqual(esperado)
    expect(capacidadesDoSistema('linux', '')).toEqual(esperado)
    expect(capacidadesDoSistema('linux', 'ubuntu:GNOME')).toEqual(esperado)
    expect(capacidadesDoSistema('linux', 'KDEX')).toEqual(esperado)
  })

  it('Linux com KDE (XDG_CURRENT_DESKTOP contém KDE): controle de janelas ligado', () => {
    expect(capacidadesDoSistema('linux', 'KDE').controleJanelas).toBe(true)
    expect(capacidadesDoSistema('linux', 'kde').controleJanelas).toBe(true)
    expect(capacidadesDoSistema('linux', 'Neon:KDE').controleJanelas).toBe(true)
    expect(capacidadesDoSistema('linux', 'KDE').trocaRapidaAtualizacao).toBe(false)
  })

  it('o desktop não muda Windows nem Mac', () => {
    expect(capacidadesDoSistema('win32', 'GNOME').controleJanelas).toBe(true)
    expect(capacidadesDoSistema('darwin', 'KDE').controleJanelas).toBe(false)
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
    expect(plataforma('linux', 'KDE').controleJanelas).toBe(true)
    const a = plataforma()
    expect(a).toBe(plataforma())
    expect(a.sistema).toBe(sistemaDe(process.platform))
  })
})
