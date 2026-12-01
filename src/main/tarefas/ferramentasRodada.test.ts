import { describe, expect, it, vi } from 'vitest'

const estado = vi.hoisted(() => ({ platform: 'win32' }))
vi.mock('../platform', async () => {
  const actual = await vi.importActual<typeof import('../platform')>('../platform')
  return { ...actual, plataforma: () => actual.capacidadesDoSistema(estado.platform) }
})
vi.mock('../config', () => ({ loadConfig: () => ({ chromeControlEnabled: false, windowsControlEnabled: true }) }))
vi.mock('../chromeBridge/tools', () => ({ createChromeMcpServer: () => ({ type: 'sdk', name: 'chrome' }) }))
vi.mock('../chromeBridge/state', () => ({ chromeBridge: {}, chromeTabMemory: () => ({}) }))
vi.mock('../windowsControl/tools', () => ({ createWindowsControlMcpServer: () => ({ type: 'sdk', name: 'windows' }) }))
vi.mock('../windowsControl/service', () => ({ windowsControl: { createScope: () => ({ cancel: () => undefined }) } }))

import { ferramentasDaRodada } from './ferramentasRodada'

describe('ferramentas da rodada agendada por sistema', () => {
  it('Windows com a permissão ligada: controle do Windows entra (como antes)', () => {
    estado.platform = 'win32'
    expect(Object.keys(ferramentasDaRodada('c1').servidores)).toEqual(['windows'])
  })

  it('Linux e Mac: sem controle do Windows, mesmo com a permissão salva como ligada', () => {
    for (const p of ['linux', 'darwin']) {
      estado.platform = p
      expect(ferramentasDaRodada('c1').servidores).not.toHaveProperty('windows')
    }
  })
})
