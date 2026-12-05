import { z } from 'zod'
import type { GithubAutoFallback } from '../../shared/github'
import type { ChromeCaller } from '../chromeBridge/tools'
import { VERIFICATION_URI } from './deviceFlow'

export const EXPECTED_APP_NAME = 'Agent Code'
const STEP_TIMEOUT_MS = 15_000
const TOTAL_TIMEOUT_MS = 60_000
export type AutoResult = { ok: true } | { ok: false; reason: GithubAutoFallback }
export interface AutoDeps {
  bridge: ChromeCaller | null
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  signal?: AbortSignal
  stepTimeoutMs?: number
}
const probeSchema = z.object({
  step: z.enum(['login', 'code', 'select', 'authorize', 'done', 'unknown']),
  inputs: z.number().int().min(0).max(16), names: z.array(z.string().max(200)).max(2), enabled: z.boolean()
})
/** Apenas a página oficial e o caminho do Device Flow, inclusive nos redirects. */
const GUARD = `location.origin === 'https://github.com' && /^\\/login\\/device(?:\\/|$)/.test(location.pathname)`
const HELPERS = `
  const vis = (el) => !!el && el.getClientRects().length > 0 && !el.disabled;
  const label = (el) => ((el && (el.textContent || el.value)) || '').replace(/\\s+/g, ' ').trim();
  const inputs = () => [...document.querySelectorAll('input[name^="user-code-"], input[name="user_code"]')].filter(vis);
  const auth = () => [...document.querySelectorAll('button, input[type=submit]')].find((b) =>
    b.getClientRects().length > 0 && (b.name === 'authorize' || /^Authorize\\b/.test(label(b))));
  const matches = (b) => !!b && label(b) === 'Authorize Agent Code' &&
    [...document.querySelectorAll('h1, h2')].some((h) => h.getClientRects().length > 0 && label(h) === 'Authorize Agent Code');
`
const PROBE = `${HELPERS}
  const b = auth();
  const text = document.body?.textContent || '';
  let step = 'unknown';
  if (/Congratulations|device is now connected|Device activated/i.test(text)) step = 'done';
  else if (b) step = 'authorize';
  else if (inputs().length) step = 'code';
  else if (document.querySelector('input[type=password]')) step = 'login';
  else if ([...document.querySelectorAll('button, input[type=submit]')].some((b) => vis(b) && /^(Continue|Select)$/.test(label(b)))) step = 'select';
  return { step, inputs: inputs().length, names: matches(b) ? ['Authorize Agent Code'] : [], enabled: !!b && !b.disabled };
`
const focusInput = (i: number): string => `${HELPERS}
  const el = inputs()[${i}];
  if (!el) return false;
  el.focus(); if (typeof el.select === 'function') el.select(); return true;
`
const CLICK_CONTINUE = `${HELPERS}
  const b = [...document.querySelectorAll('button, input[type=submit]')].find((b) => vis(b) && /^(Continue|Select)$/.test(label(b)));
  if (!b) return false; b.click(); return true;
`
const CLICK_AUTHORIZE = `${HELPERS}
  const b = auth(); if (!matches(b) || !vis(b)) return false; b.click(); return true;
`
export function appNameMatches(names: readonly string[]): boolean {
  return names.some((n) => n === EXPECTED_APP_NAME || n === `Authorize ${EXPECTED_APP_NAME}`)
}
function parseValue(reply: unknown): unknown {
  const raw = (reply as { value?: unknown } | null)?.value
  if (typeof raw !== 'string') return null
  try { return JSON.parse(raw) as unknown } catch { return null }
}
class AutomationTimeout extends Error {}
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Sem segredos: só o código curto. Toda ação revalida a página e o cancelamento. */
export async function autoAuthorize(userCode: string, verificationUri: string, deps: AutoDeps): Promise<AutoResult> {
  const bridge = deps.bridge
  if (!bridge) return { ok: false, reason: 'no-bridge' }
  if (verificationUri !== VERIFICATION_URI || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(userCode)) return { ok: false, reason: 'error' }
  const sleep = deps.sleep ?? delay
  const now = deps.now ?? Date.now
  const stepTimeout = Math.min(deps.stepTimeoutMs ?? STEP_TIMEOUT_MS, STEP_TIMEOUT_MS)
  const totalDeadline = now() + TOTAL_TIMEOUT_MS
  const wallDeadline = Date.now() + TOTAL_TIMEOUT_MS
  const check = (): void => {
    if (deps.signal?.aborted) throw new Error('cancelado')
    if (now() >= totalDeadline || Date.now() >= wallDeadline) throw new AutomationTimeout()
  }
  const bounded = async <T>(action: () => Promise<T>, ms: number): Promise<T> => {
    check()
    return new Promise<T>((resolve, reject) => {
      const cancel = (): void => { cleanup(); reject(new Error('cancelado')) }
      const timer = setTimeout(() => { cleanup(); reject(new AutomationTimeout()) }, ms)
      const cleanup = (): void => { clearTimeout(timer); deps.signal?.removeEventListener('abort', cancel) }
      deps.signal?.addEventListener('abort', cancel, { once: true })
      Promise.resolve().then(() => { check(); return action() }).then(
        (value) => { cleanup(); resolve(value) }, (error) => { cleanup(); reject(error) }
      )
    })
  }
  const call = async (method: string, params: unknown): Promise<unknown> => {
    const timeout = Math.max(1, Math.min(STEP_TIMEOUT_MS, totalDeadline - now(), wallDeadline - Date.now()))
    const reply = await bounded(() => bridge.call(method, params, timeout), timeout)
    check()
    return reply
  }
  const code = userCode.replace('-', '')
  try {
    const opened = z.object({ tabId: z.number().int().nonnegative() }).safeParse(await call('openTab', { url: VERIFICATION_URI }))
    if (!opened.success) return { ok: false, reason: 'error' }
    const tabId = opened.data.tabId
    const evaluate = async (body: string): Promise<unknown> => {
      const expression = `(() => { if (!(${GUARD}) || Date.now() >= ${wallDeadline}) return null; ${body} })()`
      return parseValue(await call('evaluate', { tabId, expression }))
    }
    let typed = false
    let continued = 0
    let authorized = false
    let deadline = now() + stepTimeout
    let last = ''
    for (;;) {
      check()
      const parsed = probeSchema.safeParse(await evaluate(PROBE))
      if (!parsed.success) return { ok: false, reason: 'error' }
      const probe = parsed.data
      const step = probe.step
      if (step !== last) { last = step; deadline = now() + stepTimeout }
      if (step === 'done') return { ok: true }
      if (step === 'login') return { ok: false, reason: 'not-logged-in' }
      if (step === 'code' && !typed) {
        const pieces = probe.inputs >= code.length ? [...code] : [userCode]
        for (let i = 0; i < pieces.length; i++) {
          if (await evaluate(focusInput(i)) !== true) return { ok: false, reason: 'error' }
          // Revalida imediatamente antes de enviar cada tecla pela ponte.
          if (await evaluate('return true;') !== true) return { ok: false, reason: 'error' }
          await call('type', { tabId, text: pieces[i] })
        }
        typed = true
        await evaluate(CLICK_CONTINUE)
      } else if (step === 'select' && continued < 2) {
        continued++
        await evaluate(CLICK_CONTINUE)
      } else if (step === 'authorize' && !authorized) {
        if (!appNameMatches(probe.names)) return { ok: false, reason: 'name-mismatch' }
        if (probe.enabled && await evaluate(CLICK_AUTHORIZE) === true) authorized = true
      }
      if (now() >= deadline) return { ok: false, reason: 'timeout' }
      await bounded(() => sleep(400), Math.min(STEP_TIMEOUT_MS, wallDeadline - Date.now()))
    }
  } catch (error) { return { ok: false, reason: error instanceof AutomationTimeout ? 'timeout' : 'error' } }
}
