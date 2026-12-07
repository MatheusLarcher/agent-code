import { useEffect, useSyncExternalStore } from 'react'
import type { GithubLoginState, GithubStatus } from '@shared/github'

interface GithubView {
  status: GithubStatus | null
  login: GithubLoginState
  open: boolean
  loading: boolean
  pending: boolean
  error: string | null
}

const initial = (): GithubView => ({ status: null, login: { phase: 'idle' }, open: false, loading: true, pending: false, error: null })
let view = initial()
let revision = 0
let initialized = false
let owned = false
let off: (() => void) | undefined
const listeners = new Set<() => void>()
const emit = (patch: Partial<GithubView>): void => {
  view = { ...view, ...patch }
  listeners.forEach((cb) => cb())
}
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
const snapshot = (): GithubView => view

function accept(login: GithubLoginState): void {
  if (!['starting', 'code'].includes(login.phase)) owned = false
  const status = view.status
  const patch: Partial<GithubView> = { login, error: login.phase === 'error' ? login.message : null }
  if (login.phase === 'connected') {
    patch.status = { configured: status?.configured ?? true, autoAvailable: status?.autoAvailable ?? false, connected: true, login: login.login }
    owned = false
  } else if (login.phase === 'not-configured') {
    patch.status = { configured: false, connected: false, autoAvailable: status?.autoAvailable ?? false }
  }
  emit(patch)
}

async function initialize(): Promise<void> {
  if (initialized || !window.api?.githubStatus) return
  initialized = true
  off = window.api.onGithubLoginChanged((state) => {
    revision++
    accept(state)
  })
  const before = revision
  try {
    const [status, login] = await Promise.all([window.api.githubStatus(), window.api.githubLoginState()])
    if (before === revision) {
      emit({ status })
      accept(login)
    } else if (!view.status) {
      // Configuration is stable; connection details belong to the newer event.
      emit({ status: { ...status, connected: view.login.phase === 'connected', login: view.login.phase === 'connected' ? view.login.login : undefined } })
    }
  } catch {
    if (before === revision) emit({ error: 'Não foi possível consultar o GitHub. Tente novamente.' })
  } finally {
    emit({ loading: false })
  }
}

export function useGithub(): GithubView {
  const state = useSyncExternalStore(subscribe, snapshot)
  useEffect(() => { void initialize() }, [])
  return state
}

/** Opening only presents consent; it never starts authorization. */
export function openGithubDialog(): void {
  emit({ open: true, error: null })
  void initialize()
}

export async function startGithubLogin(): Promise<void> {
  const active = view.login.phase === 'starting' || (view.login.phase === 'code' && view.login.expiresAt > Date.now())
  if (view.loading || view.pending || !view.status?.configured || view.status.connected || active) return
  owned = true
  emit({ pending: true, error: null, login: { phase: 'starting' } })
  const before = revision
  try {
    const state = await window.api.githubLoginStart()
    if (before === revision) accept(state)
  } catch {
    if (before === revision) accept({ phase: 'error', message: 'Não foi possível conectar. Tente novamente.' })
  } finally {
    emit({ pending: false })
  }
}

export async function closeGithubDialog(): Promise<void> {
  if (view.pending) return
  // A dialog inspecting a flow started elsewhere must not cancel that flow.
  if (owned && ['starting', 'code'].includes(view.login.phase)) {
    emit({ pending: true, error: null })
    const before = revision
    try {
      await window.api.githubLoginCancel()
      if (before === revision) accept({ phase: 'idle' })
    } catch {
      if (before === revision) {
        emit({ pending: false, error: 'Não foi possível cancelar. Tente fechar novamente.' })
        return
      }
    }
    emit({ pending: false })
  }
  owned = false
  emit({ open: false })
}

export async function disconnectGithub(): Promise<void> {
  if (view.pending || !view.status?.connected) return
  emit({ pending: true, error: null })
  const before = revision
  try {
    const status = await window.api.githubDisconnect()
    // An idle event only ends authorization; the disconnect response is what
    // confirms local credential removal. A newer login/error event still wins.
    if (before === revision || view.login.phase === 'idle') {
      emit({ status })
      accept({ phase: 'idle' })
    }
    owned = false
  } catch {
    if (before === revision) emit({ error: 'Não foi possível desconectar. Tente novamente.' })
  } finally {
    emit({ pending: false })
  }
}

export function retryGithubStatus(): void {
  if (view.pending || view.loading) return
  off?.()
  initialized = false
  emit({ loading: true, error: null })
  void initialize()
}

/** Test isolation, including the main-process subscription. */
export function __resetGithubStore(): void {
  off?.()
  off = undefined
  initialized = false
  owned = false
  revision = 0
  view = initial()
}
