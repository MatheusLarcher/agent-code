import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConvSummary } from '../core/types'
import type { RemoteCentral } from '@shared/central'

const remote = vi.hoisted(() => {
  const state = { conversations: [] as ConvSummary[] }
  return { state, request: vi.fn(), store: { set: (patch: (s: typeof state) => typeof state) => Object.assign(state, patch(state)) } }
})
vi.mock('../app/runtime', () => ({ client: remote }))
import { centralPageState, fetchCentral } from './centralPaging'

const feed = (start: number, end: number): RemoteCentral => ({
  entries: Array.from({ length: end - start }, (_, i) => ({ id: `e${start + i}`, kind: 'request', text: 'texto' })),
  rail: [], questions: []
}) as unknown as RemoteCentral
const ids = (): string[] => remote.state.conversations[0].central!.entries.map((e) => e.id)

describe('feed paginado da Central', () => {
  beforeEach(() => {
    remote.request.mockReset()
    remote.state.conversations = [{ id: 'central', title: 'Central', cwd: '', updatedAt: 1, busy: false, connected: true }]
    centralPageState.loaded = false
    centralPageState.hasOlder = false
  })
  it('busca últimas e anteriores pela rede, sem duplicar nem apagar páginas no poll', async () => {
    remote.request.mockResolvedValueOnce({ central: feed(50, 80), hasOlder: true })
    await fetchCentral()
    expect(ids()).toHaveLength(30)
    remote.request.mockResolvedValueOnce({ central: feed(20, 50), hasOlder: true })
    await fetchCentral(true)
    expect(remote.request).toHaveBeenLastCalledWith('/api/central?before=e50')
    expect(ids()).toHaveLength(60)
    remote.request.mockResolvedValueOnce({ central: feed(55, 85), hasOlder: true })
    await fetchCentral()
    expect(ids()).toHaveLength(65)
    expect(new Set(ids()).size).toBe(65)
    expect(ids()[0]).toBe('e20')
  })
  it('reconnect busca o intervalo novo até sobrepor o feed anterior', async () => {
    remote.request.mockResolvedValueOnce({ central: feed(0, 30), hasOlder: false })
    await fetchCentral()
    remote.request.mockResolvedValueOnce({ central: feed(70, 100), hasOlder: true })
      .mockResolvedValueOnce({ central: feed(40, 70), hasOlder: true })
      .mockResolvedValueOnce({ central: feed(10, 40), hasOlder: true })
    await fetchCentral()
    expect(ids()).toEqual(Array.from({ length: 100 }, (_, i) => `e${i}`))
    expect(centralPageState.hasOlder).toBe(false)
  })
  it('poll em voo não descarta a página anterior solicitada', async () => {
    remote.request.mockResolvedValueOnce({ central: feed(50, 80), hasOlder: true })
    await fetchCentral()
    let resolve!: (v: unknown) => void
    remote.request.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
      .mockResolvedValueOnce({ central: feed(20, 50), hasOlder: true })
    const poll = fetchCentral()
    const older = fetchCentral(true)
    resolve({ central: feed(50, 80), hasOlder: true })
    await Promise.all([poll, older])
    expect(ids()).toHaveLength(60)
    expect(remote.request).toHaveBeenLastCalledWith('/api/central?before=e50')
  })
  it('âncora perdida: teto de duas páginas extras, volta à janela recente e deixa o resto no botão', async () => {
    remote.request.mockResolvedValueOnce({ central: feed(0, 30), hasOlder: false })
    await fetchCentral()
    remote.request.mockReset()
    remote.request.mockResolvedValueOnce({ central: feed(970, 1000), hasOlder: true })
      .mockResolvedValueOnce({ central: feed(940, 970), hasOlder: true })
      .mockResolvedValueOnce({ central: feed(910, 940), hasOlder: true })
      .mockResolvedValue({ central: feed(880, 910), hasOlder: true })
    await fetchCentral()
    expect(remote.request).toHaveBeenCalledTimes(3)
    expect(ids()).toHaveLength(90)
    expect(ids()[0]).toBe('e910')
    expect(centralPageState.hasOlder).toBe(true)
  })
  it('poll também atualiza, por IDs, entradas antigas já carregadas que ainda mudam', async () => {
    const entries = [
      { id: 'a', kind: 'request', state: 'asking', text: 'x' },
      { id: 'b', kind: 'request', state: 'delivered', text: 'y' },
      { id: 'c', kind: 'reply', activity: { done: false } },
      { id: 'd', kind: 'reply', activity: { done: true } }
    ]
    const first = feed(4, 30)
    remote.request.mockResolvedValueOnce({ central: { ...first, entries: [...entries, ...first.entries] }, hasOlder: false })
    await fetchCentral()
    remote.request.mockResolvedValueOnce({ central: feed(20, 50), hasOlder: true })
      .mockResolvedValueOnce({ entries: [{ id: 'a', kind: 'request', state: 'delivered', text: 'x' }, { id: 'c', kind: 'reply', activity: { done: true } }], removed: [] })
    await fetchCentral()
    const last = remote.request.mock.calls.at(-1)![0] as string
    expect(last.startsWith('/api/central?onlyIds=1&ids=')).toBe(true)
    expect(JSON.parse(decodeURIComponent(last.split('ids=')[1]))).toEqual(['a', 'c'])
    const byId = new Map(remote.state.conversations[0].central!.entries.map((e) => [e.id, e as unknown as Record<string, unknown>]))
    expect(byId.get('a')).toMatchObject({ state: 'delivered' })
    expect(byId.get('c')).toMatchObject({ activity: { done: true } })
  })
})
