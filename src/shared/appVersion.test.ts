import { describe, expect, it } from 'vitest'
import { extractVersion, isNewerVersion } from './appVersion'

describe('appVersion', () => {
  it('lê a versão do nome do APK', () => {
    expect(extractVersion('AgentCode-celular-0.1.233-release.apk')).toBe('0.1.233')
    expect(extractVersion('agent-remote.apk')).toBeNull()
  })
  it('só considera nova a versão estritamente maior', () => {
    expect(isNewerVersion('0.1.234', '0.1.233')).toBe(true)
    expect(isNewerVersion('0.2.0', '0.1.999')).toBe(true)
    expect(isNewerVersion('0.1.233', '0.1.233')).toBe(false)
    expect(isNewerVersion('0.1.9', '0.1.10')).toBe(false)
  })
  it('versão ilegível nunca oferece atualização', () => {
    expect(isNewerVersion(null, '0.1.1')).toBe(false)
    expect(isNewerVersion('0.1.2', null)).toBe(false)
  })
})
