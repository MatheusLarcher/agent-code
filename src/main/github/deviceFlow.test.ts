// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fetchGithubUser, pollForToken, requestDeviceCode, type DeviceCode, type FetchLike } from './deviceFlow'
const device = { device_code: 'device', user_code: 'ABCD-EFGH', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 }
const response = (body: unknown, ok = true): ReturnType<FetchLike> => Promise.resolve({ ok, status: ok ? 200 : 400, json: async () => body })
const code: DeviceCode = { deviceCode: 'device', userCode: 'ABCD-EFGH', verificationUri: device.verification_uri, expiresInS: 20, intervalS: 5 }
describe('fronteira HTTP GitHub', () => {
  it.each([null, [], 'html', { ...device, verification_uri: 'https://evil.test/login/device' }, { ...device, expires_in: -1 }, { ...device, interval: Infinity }, { ...device, user_code: '<script>' }])('recusa resposta inválida sem propagar conteúdo externo (%j)', async (body) => {
    await expect(requestDeviceCode('id', async () => response(body))).rejects.toThrow()
  })
  it('não aceita código em resposta HTTP de erro', async () => {
    await expect(requestDeviceCode('id', async () => response(device, false))).rejects.toThrow()
  })
  it.each([null, { login: 'ana\nuser.email=x', id: 4 }, { login: 'ana', id: 1.2 }, { login: 'ana', id: Number.MAX_SAFE_INTEGER + 1 }])('valida conta externa (%j)', async (body) => {
    expect(await fetchGithubUser('secret', async () => response(body))).toBeNull()
  })
  it('bloqueia redirects HTTP para não enviar credencial a outro endereço', async () => {
    await fetchGithubUser('secret', async (_url, init) => {
      expect(init.redirect).toBe('error')
      expect(init.signal).toBeInstanceOf(AbortSignal)
      return response({ login: 'ana', id: 4 })
    })
  })
  it('HTTP de erro com access_token não conecta', async () => {
    const result = await pollForToken('id', code, { fetchFn: async () => response({ access_token: 'secret' }, false), sleep: async () => undefined, now: () => 0 })
    expect(result.kind).toBe('error')
  })
  it('slow_down nunca reduz o intervalo e o prazo local encerra o fluxo', async () => {
    let clock = 0
    const intervals: number[] = []
    const result = await pollForToken('id', code, {
      fetchFn: async () => response({ error: 'slow_down', interval: 1 }), now: () => clock,
      sleep: async (ms) => { intervals.push(ms); clock += ms }
    })
    expect(result.kind).toBe('expired')
    expect(intervals).toEqual([5000, 10000, 5000])
  })
  it('cancelamento na resposta do token prevalece sobre o sucesso HTTP', async () => {
    const controller = new AbortController()
    const result = await pollForToken('id', code, {
      fetchFn: async () => { controller.abort(); return response({ access_token: 'secret' }) },
      sleep: async () => undefined, now: () => 0, signal: controller.signal
    })
    expect(result.kind).toBe('canceled')
  })
})
