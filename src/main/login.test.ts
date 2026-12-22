// @vitest-environment node
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const boundary = vi.hoisted(() => ({ spawn: vi.fn(), authenticated: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: boundary.spawn }))
vi.mock('./claudeCli', () => ({ claudeCliPath: () => 'bundled-claude.exe' }))
vi.mock('./auth', () => ({
  isAuthenticated: boundary.authenticated,
  envForConfigDir: (dir?: string) => ({ CLAUDE_CONFIG_DIR: dir })
}))
import { claudeLoginState, onClaudeLoginState, runClaudeLogin, submitClaudeLoginCode } from './login'

let child: EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: ReturnType<typeof vi.fn> }
beforeEach(() => {
  vi.useFakeTimers()
  boundary.authenticated.mockReset().mockResolvedValue(true)
  child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn() })
  boundary.spawn.mockReset().mockReturnValue(child)
})
afterEach(() => vi.useRealTimers())

describe('renovar login Claude', () => {
  it('inicia o OAuth mesmo com auth status loggedIn:true e entrega à tela o link reserva, sem abrir outra aba', async () => {
    const states: unknown[] = []
    onClaudeLoginState((s) => states.push(s))
    const url = 'https://claude.ai/oauth/authorize?test=1'
    const result = runClaudeLogin(() => undefined, 'account-dir')
    await vi.advanceTimersByTimeAsync(0)
    child.stdout.write('Visit https://claude.ai/oauth/authorize?test=1\n')
    await vi.advanceTimersByTimeAsync(0)
    expect(claudeLoginState()).toEqual({ active: true, url })
    child.stdout.write('Login successful\n')
    child.emit('exit', 0)
    expect(await result).toBe(true)
    // Só o CLI foi iniciado (é ele quem abre o navegador); o link some no fim.
    expect(boundary.spawn).toHaveBeenCalledTimes(1)
    expect(states).toEqual([{ active: true }, { active: true, url }, { active: false }])
    expect(claudeLoginState()).toEqual({ active: false })
  })

  it('manda o e-mail da conta para a página de login, e só se for um e-mail de verdade', async () => {
    const args = async (email: string): Promise<string[]> => {
      const result = runClaudeLogin(() => undefined, 'account-dir', email)
      await vi.advanceTimersByTimeAsync(0)
      child.emit('exit', 1)
      await result
      return boundary.spawn.mock.lastCall?.[1] as string[]
    }
    expect(await args('dois@x.com')).toEqual(['auth', 'login', '--claudeai', '--email', 'dois@x.com'])
    expect(await args('--console@x.com')).toEqual(['auth', 'login', '--claudeai'])
  })

  it('não encerra OAuth antes da autorização por causa da credencial antiga', async () => {
    const result = runClaudeLogin(() => undefined)
    let finished = false
    void result.then(() => { finished = true })
    await vi.advanceTimersByTimeAsync(5000)
    const premature = finished
    child.emit('exit', 0)
    await result
    expect(premature).toBe(false)
  })

  it('login cancelado falha mesmo com credencial antiga salva', async () => {
    const result = runClaudeLogin(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    child.emit('exit', 1)
    expect(await result).toBe(false)
  })

  it('timeout falha mesmo se a conta antiga aparece como logada', async () => {
    const result = runClaudeLogin(() => undefined)
    await vi.advanceTimersByTimeAsync(180_000)
    expect(await result).toBe(false)
  })
})

describe('colar o código de autenticação', () => {
  const CODE = 'K2CDxHRRF4s6kdgvIQ77Dhty6zXZoJWk7x#jyGkIlJ_rCFI5dAfOxYGhT-NtNz'
  const stdinText = (): string => String(child.stdin.read() ?? '')

  it('sem login em andamento ou com texto que não é código, recusa sem escrever nada', async () => {
    expect(submitClaudeLoginCode(CODE)).toEqual({ ok: false, reason: 'no-login' })
    const result = runClaudeLogin(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    for (const bad of ['curto#x', 'https://claude.ai/x#y', 'sem-cerquilha-mas-bem-comprido-demais', 42, 'a b'.repeat(3000)]) {
      expect(submitClaudeLoginCode(bad)).toEqual({ ok: false, reason: 'invalid' })
    }
    expect(stdinText()).toBe('')
    child.emit('exit', 1)
    await result
  })

  it('entrega ao CLI o código colado (quebra de linha removida), sem pôr no log, e conclui o login', async () => {
    const states: unknown[] = []
    onClaudeLoginState((s) => states.push(s))
    const log = vi.fn()
    const result = runClaudeLogin(log)
    await vi.advanceTimersByTimeAsync(0)
    expect(submitClaudeLoginCode(`  ${CODE.slice(0, 20)}\n${CODE.slice(20)}  `)).toEqual({ ok: true })
    expect(stdinText()).toBe(`${CODE}\n`)
    child.stdout.write('Login successful\n')
    expect(await result).toBe(true)
    expect(JSON.stringify(log.mock.calls)).not.toContain(CODE.slice(0, 12))
    expect(states).toEqual([{ active: true }, { active: false }])
    expect(submitClaudeLoginCode(CODE)).toEqual({ ok: false, reason: 'no-login' })
  })

  it('código recusado pelo Claude termina o login e avisa a tela', async () => {
    const states: unknown[] = []
    onClaudeLoginState((s) => states.push(s))
    const result = runClaudeLogin(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    submitClaudeLoginCode(CODE)
    child.stderr.write("Couldn't log in: That code wasn't accepted.\n")
    await vi.advanceTimersByTimeAsync(0)
    child.emit('exit', 1)
    expect(await result).toBe(false)
    expect(states.at(-1)).toEqual({ active: false, codeRejected: true })
  })
})
