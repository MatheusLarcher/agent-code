import { afterEach, expect, it, vi } from 'vitest'
import { createGitFetchQueue } from './gitFetchQueue'
import { registerGitNetworkIpc } from './gitNetworkIpc'
import { GitNetworkChannels } from '../../shared/gitNetwork'
import type { GitNetwork } from './gitNetwork'

afterEach(() => vi.useRealTimers())
it('queues one visible fetch at a time, drops invisible work, pauses offline/minimized, refreshes at five minutes, disposes', async () => {
  vi.useFakeTimers()
  let paused = false, finish: (() => void) | undefined
  const fetch = vi.fn(() => new Promise<{ ok: boolean }>((resolve) => { finish = () => resolve({ ok: true }) }))
  const changed = vi.fn()
  const queue = createGitFetchQueue({ fetch, changed, paused: () => paused })
  queue.watch({ paths: ['/a', '/b'], online: true })
  expect(fetch).toHaveBeenCalledTimes(1)
  queue.watch({ paths: ['/a', '/c'], online: false })
  finish!(); await vi.advanceTimersByTimeAsync(1000)
  expect(fetch).toHaveBeenCalledTimes(1)
  paused = true; queue.watch({ paths: ['/a', '/c'], online: true })
  await vi.advanceTimersByTimeAsync(1000); expect(fetch).toHaveBeenCalledTimes(1)
  paused = false; await vi.advanceTimersByTimeAsync(1000)
  expect(fetch).toHaveBeenLastCalledWith('/c'); expect(fetch).not.toHaveBeenCalledWith('/b')
  finish!(); await vi.advanceTimersByTimeAsync(1000)
  expect(fetch).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(300_000)
  expect(fetch).toHaveBeenCalledTimes(3)
  queue.dispose(); finish!(); await vi.advanceTimersByTimeAsync(300_000)
  expect(fetch).toHaveBeenCalledTimes(3)
})
it('silent fetch failure does not emit changed', async () => {
  const changed = vi.fn()
  const queue = createGitFetchQueue({ fetch: async () => ({ ok: false }), changed, paused: () => false })
  queue.watch({ paths: ['/a'], online: true }); await Promise.resolve(); await Promise.resolve()
  expect(changed).not.toHaveBeenCalled(); queue.dispose()
})
it('IPC validates every boundary, caps visibility, and never exposes raw exceptions', async () => {
  const handlers = new Map<string, (event: unknown, arg: unknown) => unknown>()
  const fail = vi.fn(async () => { throw new Error('https://token@github.com secret env') })
  const network = { fetch: fail, pull: fail, push: fail, saveAndPush: fail, info: fail } as unknown as GitNetwork
  const ipc = registerGitNetworkIpc({ ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) }, network, changed: vi.fn(), paused: () => true })
  const invoke = (channel: string, arg: unknown) => handlers.get(channel)!(null, arg)
  for (const channel of [GitNetworkChannels.fetch, GitNetworkChannels.pull, GitNetworkChannels.push]) {
    expect(await invoke(channel, 'relative')).toMatchObject({ code: 'invalid-input' })
    expect(await invoke(channel, '/valid')).toMatchObject({ code: 'operation-failed' })
    expect(JSON.stringify(await invoke(channel, '/valid'))).not.toContain('token')
  }
  expect(await invoke(GitNetworkChannels.saveAndPush, { cwd: '/a', files: ['../secret'], message: 'x' })).toMatchObject({ code: 'invalid-input' })
  expect(await invoke(GitNetworkChannels.saveAndPush, { cwd: '/a', files: ['ok'], message: 'x', extra: 1 })).toMatchObject({ code: 'invalid-input' })
  expect(await invoke(GitNetworkChannels.watchVisible, { paths: Array(101).fill('/a'), online: true })).toEqual({ ok: false })
  expect(await invoke(GitNetworkChannels.watchVisible, { paths: ['/a'], online: true })).toEqual({ ok: true })
  expect(await invoke(GitNetworkChannels.info, '/valid')).toMatchObject({ canPush: false })
  ipc.dispose()
})
