import { beforeEach, describe, expect, it, vi } from 'vitest'

const request = vi.fn()
vi.mock('../app/runtime', () => ({ client: { request: (...a: unknown[]) => request(...a), store: { get: () => ({ base: 'http://pc:1' }) } }, toast: vi.fn() }))

import { checkUpdate, startUpdate, update } from './appUpdate'

function apk(version: string | null): void {
  ;(window as unknown as { Capacitor: unknown }).Capacitor = { nativePromise: async () => ({ version }) }
}

describe('appUpdate', () => {
  beforeEach(() => {
    request.mockReset()
    update.set({ status: 'idle', installed: null, latest: null, size: 0, dismissed: false })
  })
  it('oferece quando o PC tem versão mais nova', async () => {
    apk('0.1.233')
    request.mockResolvedValue({ available: true, version: '0.1.234', size: 10 })
    await checkUpdate()
    expect(update.get()).toMatchObject({ status: 'available', latest: '0.1.234', installed: '0.1.233' })
  })
  it('não oferece quando já está na mesma versão', async () => {
    apk('0.1.233')
    request.mockResolvedValue({ available: true, version: '0.1.233', size: 10 })
    await checkUpdate()
    expect(update.get().status).toBe('current')
  })
  it('atualizar baixa o /download do PC pareado', () => {
    const enqueue = vi.fn()
    ;(window as unknown as { AgentDownload: unknown }).AgentDownload = { enqueue }
    update.set({ latest: '0.1.234' })
    startUpdate()
    expect(enqueue).toHaveBeenCalledWith('http://pc:1/download', 'AgentCode-0.1.234.apk')
  })
})
