import { z } from 'zod'

export const GITHUB_SCOPE = 'repo'
export const VERIFICATION_URI = 'https://github.com/login/device'
const DEVICE_CODE_URL = 'https://github.com/login/device/code'
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token'
const GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:device_code'
const HEADERS = { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Agent-Code' }
const secret = z.string().min(1).max(2048).regex(/^[A-Za-z0-9_.-]+$/)
export const githubUserSchema = z.object({
  login: z.string().min(1).max(39).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/),
  id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
})
const deviceSchema = z.object({
  device_code: secret,
  user_code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/),
  verification_uri: z.literal(VERIFICATION_URI),
  expires_in: z.number().int().min(1).max(1800),
  interval: z.number().int().min(1).max(60).default(5)
})
const tokenSchema = z.object({ access_token: secret, scope: z.string().max(1024).default(''), token_type: z.literal('bearer').optional() })
const errorSchema = z.object({ error: z.string().min(1).max(100), interval: z.number().int().min(1).max(300).optional() })

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal; redirect?: 'error' }) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>
export interface DeviceCode { deviceCode: string; userCode: string; verificationUri: string; expiresInS: number; intervalS: number }
export type PollOutcome =
  | { kind: 'token'; token: string; scope: string }
  | { kind: 'expired' }
  | { kind: 'denied' }
  | { kind: 'canceled' }
  | { kind: 'error'; message: string }
export class DeviceFlowError extends Error {}
const requestSignal = (signal?: AbortSignal): AbortSignal => signal
  ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000)

export async function requestDeviceCode(clientId: string, fetchFn: FetchLike, signal?: AbortSignal): Promise<DeviceCode> {
  try {
    const res = await fetchFn(DEVICE_CODE_URL, {
      method: 'POST', headers: HEADERS, redirect: 'error', signal: requestSignal(signal),
      body: new URLSearchParams({ client_id: clientId, scope: GITHUB_SCOPE }).toString()
    })
    const body: unknown = await res.json()
    const error = errorSchema.safeParse(body)
    if (error.success && error.data.error === 'device_flow_disabled') {
      throw new DeviceFlowError('O app "Agent Code" no GitHub ainda não aceita conexão por código.')
    }
    const parsed = deviceSchema.safeParse(body)
    if (!res.ok || error.success || !parsed.success) throw new DeviceFlowError('O GitHub respondeu de um jeito inesperado. Tente de novo.')
    const d = parsed.data
    return { deviceCode: d.device_code, userCode: d.user_code, verificationUri: VERIFICATION_URI, expiresInS: d.expires_in, intervalS: d.interval }
  } catch (error) {
    if (error instanceof DeviceFlowError) throw error
    throw new DeviceFlowError('Sem conexão com o GitHub. Confira a internet e tente de novo.')
  }
}
export interface PollDeps {
  fetchFn: FetchLike
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  now: () => number
  signal?: AbortSignal
}
export async function pollForToken(clientId: string, code: DeviceCode, deps: PollDeps): Promise<PollOutcome> {
  let intervalS = code.intervalS
  const deadline = deps.now() + code.expiresInS * 1000
  for (;;) {
    if (deps.signal?.aborted) return { kind: 'canceled' }
    await deps.sleep(Math.min(intervalS * 1000, Math.max(0, deadline - deps.now())), deps.signal).catch(() => undefined)
    if (deps.signal?.aborted) return { kind: 'canceled' }
    if (deps.now() >= deadline) return { kind: 'expired' }
    try {
      const res = await deps.fetchFn(ACCESS_TOKEN_URL, {
        method: 'POST', headers: HEADERS, redirect: 'error', signal: requestSignal(deps.signal),
        body: new URLSearchParams({ client_id: clientId, device_code: code.deviceCode, grant_type: GRANT_TYPE }).toString()
      })
      const body: unknown = await res.json()
      if (deps.signal?.aborted) return { kind: 'canceled' }
      if (deps.now() >= deadline) return { kind: 'expired' }
      const token = tokenSchema.safeParse(body)
      const error = errorSchema.safeParse(body)
      if (res.ok && token.success && !error.success) return { kind: 'token', token: token.data.access_token, scope: token.data.scope }
      if (!error.success) return { kind: 'error', message: 'O GitHub respondeu de um jeito inesperado. Tente de novo.' }
      switch (error.data.error) {
        case 'authorization_pending': continue
        case 'slow_down': intervalS = Math.max(intervalS + 5, error.data.interval ?? 0); continue
        case 'expired_token': return { kind: 'expired' }
        case 'access_denied': return { kind: 'denied' }
        default: return { kind: 'error', message: 'O GitHub recusou a conexão. Tente de novo.' }
      }
    } catch {
      if (deps.signal?.aborted) return { kind: 'canceled' }
      // Falha de rede: tenta novamente dentro da validade do código.
    }
  }
}
export interface GithubUser { login: string; id: number }
export async function fetchGithubUser(token: string, fetchFn: FetchLike, signal?: AbortSignal): Promise<GithubUser | null> {
  try {
    const res = await fetchFn('https://api.github.com/user', {
      method: 'GET', redirect: 'error', signal: requestSignal(signal),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'Agent-Code', 'X-GitHub-Api-Version': '2022-11-28' }
    })
    if (!res.ok) return null
    const parsed = githubUserSchema.safeParse(await res.json())
    return signal?.aborted || !parsed.success ? null : parsed.data
  } catch { return null }
}
