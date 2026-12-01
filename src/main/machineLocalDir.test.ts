import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: true } }))

import { linuxDataDir, machineLocalDir } from './machineLocalDir'

describe('machineLocalDir por sistema', () => {
  it('Windows: %LOCALAPPDATA% (como sempre); sem a variável, AppData\\Local da home', () => {
    expect(machineLocalDir('win32', { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'C:\\Users\\u')).toBe(join('C:\\Users\\u\\AppData\\Local', 'agent-code'))
    expect(machineLocalDir('win32', {}, 'C:\\Users\\u')).toBe(join('C:\\Users\\u', 'AppData', 'Local', 'agent-code'))
  })

  it('Mac: Application Support (sem mudança)', () => {
    expect(machineLocalDir('darwin', {}, '/Users/u')).toBe(join('/Users/u', 'Library', 'Application Support', 'agent-code'))
  })

  it('Linux: $XDG_DATA_HOME ou ~/.local/share — nunca ~/AppData/Local', () => {
    expect(machineLocalDir('linux', { XDG_DATA_HOME: '/dados/u' }, '/home/u')).toBe('/dados/u/agent-code')
    expect(machineLocalDir('linux', {}, '/home/u')).toBe('/home/u/.local/share/agent-code')
    expect(machineLocalDir('linux', { LOCALAPPDATA: 'C:\\x' }, '/home/u')).toBe('/home/u/.local/share/agent-code')
  })

  it('XDG_DATA_HOME vazio ou relativo é ignorado (a especificação exige caminho absoluto)', () => {
    expect(linuxDataDir({ XDG_DATA_HOME: '  ' }, '/home/u', 'x')).toBe('/home/u/.local/share/x')
    expect(linuxDataDir({ XDG_DATA_HOME: 'rel/dir' }, '/home/u', 'x')).toBe('/home/u/.local/share/x')
  })
})
