// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://github.com/login/device"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChromeCaller } from '../chromeBridge/tools'
import { appNameMatches, autoAuthorize } from './autoAuthorize'

/**
 * Página falsa do GitHub servida pelo jsdom e uma ponte simulada que faz o que
 * a extensão faz: openTab, evaluate (roda o JS na página) e type (insere texto
 * no campo em foco). As expressões do roteiro rodam de verdade contra o DOM.
 */

type Page = 'code' | 'authorize' | 'login' | 'done'

function render(page: Page, appName: string): void {
  if (page === 'login') {
    document.body.innerHTML = '<form><input name="login"><input type="password" name="password"><button>Sign in</button></form>'
    return
  }
  if (page === 'done') {
    document.body.innerHTML = '<h1>Congratulations, you\'re all set!</h1><p>Your device is now connected.</p>'
    return
  }
  if (page === 'code') {
    const inputs = Array.from({ length: 8 }, (_, i) => `<input name="user-code-${i}" maxlength="1">`).join('')
    document.body.innerHTML = `<h1>Device Activation</h1><form>${inputs}<button type="button" id="go">Continue</button></form>`
    return
  }
  document.body.innerHTML = `<h2>Authorize ${appName}</h2><p><strong>${appName}</strong> by LarcherTech</p>
    <button type="button" name="authorize" value="1" id="auth" disabled>Authorize ${appName}</button>`
}

function fakeChrome(start: Page, appName = 'Agent Code', expectedCode = 'WDJBMJHT') {
  const log: string[] = []
  let page: Page = start
  const go = (next: Page): void => {
    page = next
    render(page, appName)
    wire()
  }
  const wire = (): void => {
    document.getElementById('go')?.addEventListener('click', () => {
      const typed = [...document.querySelectorAll<HTMLInputElement>('input[name^="user-code-"]')].map((i) => i.value).join('')
      log.push(`continue:${typed}`)
      if (typed === expectedCode) go('authorize')
    })
    const auth = document.getElementById('auth') as HTMLButtonElement | null
    if (auth) {
      // O GitHub liga o botão um instante depois (contra clique enganado).
      setTimeout(() => (auth.disabled = false), 0)
      auth.addEventListener('click', () => {
        log.push('authorize')
        go('done')
      })
    }
  }
  const bridge: ChromeCaller = {
    async call(method, params) {
      const p = (params ?? {}) as Record<string, unknown>
      log.push(method)
      if (method === 'openTab') {
        go(page)
        return { tabId: 7, url: p.url, title: 'GitHub' }
      }
      if (method === 'evaluate') {
        const raw = window.eval(String(p.expression)) as unknown
        return { value: JSON.stringify(raw), tabId: 7 }
      }
      if (method === 'type') {
        const el = document.activeElement as HTMLInputElement | null
        if (el && 'value' in el) el.value += String(p.text)
        return { tabId: 7 }
      }
      throw new Error(`método inesperado: ${method}`)
    }
  }
  return { bridge, log }
}

const fastClock = () => {
  let t = 0
  return { now: () => t, sleep: async (ms: number) => void (await new Promise((r) => setTimeout(r, 0)), (t += ms)) }
}

beforeEach(() => {
  // jsdom não faz layout: considera todo elemento visível.
  Element.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList
  }
})

afterEach(() => vi.useRealTimers())

describe('Conectar GitHub sozinho pelo Chrome', () => {
  it('URI externa não abre aba nem envia o código', async () => {
    const call = vi.fn()
    expect(await autoAuthorize('WDJB-MJHT', 'https://evil.test', { bridge: { call } })).toEqual({ ok: false, reason: 'error' })
    expect(call).not.toHaveBeenCalled()
  })

  it('redirect para outra origem não digita nem autoriza', async () => {
    const { bridge, log } = fakeChrome('code')
    const guarded: ChromeCaller = { call: async (method, params, timeout) => {
      if (method === 'evaluate') {
        const expression = (params as { expression: string }).expression
        return { value: JSON.stringify(window.eval(`((location) => ${expression})({ origin: 'https://evil.test', pathname: '/login/device' })`)) }
      }
      return bridge.call(method, params, timeout)
    } }
    expect(await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: guarded, ...fastClock() })).toEqual({ ok: false, reason: 'error' })
    expect(log).not.toContain('type')
    expect(log).not.toContain('authorize')
  })

  it('um strong com Agent Code não valida o app realmente autorizado', async () => {
    const { bridge, log } = fakeChrome('authorize', 'Outro App')
    const decoy: ChromeCaller = { call: async (method, params, timeout) => {
      const result = await bridge.call(method, params, timeout)
      if (method === 'openTab') document.body.insertAdjacentHTML('beforeend', '<strong>Agent Code</strong>')
      return result
    } }
    expect(await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: decoy, ...fastClock() })).toEqual({ ok: false, reason: 'name-mismatch' })
    expect(log).not.toContain('authorize')
  })

  it('cancelado antes de começar não abre a aba', async () => {
    const controller = new AbortController()
    controller.abort()
    const call = vi.fn()
    await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: { call }, signal: controller.signal })
    expect(call).not.toHaveBeenCalled()
  })

  it('cancelamento durante digitação não envia as próximas teclas ou clique', async () => {
    const controller = new AbortController()
    const { bridge, log } = fakeChrome('code')
    const canceling: ChromeCaller = { call: async (method, params, timeout) => {
      const result = await bridge.call(method, params, timeout)
      if (method === 'type') controller.abort()
      return result
    } }
    await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: canceling, signal: controller.signal, ...fastClock() })
    expect(log.filter((m) => m === 'type')).toHaveLength(1)
    expect(log).not.toContain('authorize')
    expect(log.some((m) => m.startsWith('continue:'))).toBe(false)
  })

  it('ponte que nunca responde tem limite de 15 segundos', async () => {
    vi.useFakeTimers()
    const result = autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: { call: () => new Promise(() => undefined) } })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await result).toEqual({ ok: false, reason: 'timeout' })
  })

  it('cancelamento interrompe imediatamente a espera da ponte', async () => {
    const controller = new AbortController()
    const result = autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', {
      bridge: { call: () => new Promise(() => undefined) }, signal: controller.signal
    })
    controller.abort()
    expect(await result).toEqual({ ok: false, reason: 'error' })
  })

  it('mudanças repetidas de página não renovam o limite total', async () => {
    let t = 0
    let toggle = false
    const bridge: ChromeCaller = { call: async (method) => {
      if (method === 'openTab') return { tabId: 7 }
      toggle = !toggle
      return { value: JSON.stringify({ step: toggle ? 'unknown' : 'select', inputs: 0, names: [], enabled: false }) }
    } }
    const result = await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge, now: () => t, sleep: async (ms) => { t += ms } })
    expect(result).toEqual({ ok: false, reason: 'timeout' })
    expect(t).toBe(60_000)
  })
  it('digita o código, avança, confere o nome "Agent Code" e autoriza', async () => {
    const { bridge, log } = fakeChrome('code')
    const r = await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge, ...fastClock() })
    expect(r).toEqual({ ok: true })
    expect(log).toContain('continue:WDJBMJHT')
    expect(log).toContain('authorize')
    expect(log.filter((m) => m === 'type')).toHaveLength(8)
  })

  it('nome do app diferente: não clica em Authorize e cai no manual', async () => {
    const { bridge, log } = fakeChrome('code', 'Outro App')
    const r = await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge, ...fastClock() })
    expect(r).toEqual({ ok: false, reason: 'name-mismatch' })
    expect(log).not.toContain('authorize')
  })

  it('não logado no GitHub: cai no manual', async () => {
    const { bridge } = fakeChrome('login')
    expect(await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge, ...fastClock() })).toEqual({
      ok: false,
      reason: 'not-logged-in'
    })
  })

  it('página sem o elemento esperado: desiste em ~15 s', async () => {
    const { bridge } = fakeChrome('code')
    document.body.innerHTML = '<p>Página estranha</p>'
    const fake: ChromeCaller = {
      call: async (method, params) => {
        if (method === 'openTab') return { tabId: 7 }
        return bridge.call(method, params)
      }
    }
    expect(await autoAuthorize('WDJB-MJHT', 'https://github.com/login/device', { bridge: fake, ...fastClock() })).toEqual({
      ok: false,
      reason: 'timeout'
    })
  })

  it('sem ponte, ou ponte que falha: manual sem erro assustador', async () => {
    expect(await autoAuthorize('X', 'u', { bridge: null })).toEqual({ ok: false, reason: 'no-bridge' })
    const broken: ChromeCaller = { call: async () => Promise.reject(new Error('Chrome não conectado')) }
    expect(await autoAuthorize('X', 'u', { bridge: broken })).toEqual({ ok: false, reason: 'error' })
  })

  it('confere o nome exato', () => {
    expect(appNameMatches(['Authorize Agent Code'])).toBe(true)
    expect(appNameMatches(['Agent Code'])).toBe(true)
    expect(appNameMatches(['Agent Code Evil'])).toBe(false)
    expect(appNameMatches(['Authorize Agent Codex'])).toBe(false)
  })
})
