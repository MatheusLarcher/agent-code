import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adminRunTool, ADMIN_RUN_DESCRIPTION, runAsAdmin } from './adminRun'
import {
  ADMIN_HELPER_PATH, ADMIN_POLKIT_ACTION, definirAdminSemSenha, lerAdminSemSenha, runAsAdminLinux,
  type LinuxAdminDeps
} from './adminRunLinux'
import { ADMIN_OUTPUT_MAX, type ExecResult } from './limites'

let tmpRoot: string
beforeEach(() => { tmpRoot = mkdtempSync(path.join(tmpdir(), 'admin-linux-test-')) })
afterEach(() => rmSync(tmpRoot, { recursive: true, force: true }))

type Call = { file: string; args: string[]; timeoutMs: number; script?: string }

/** Exec falso: responde por programa; no `pkexec run` guarda o script lido antes de ele ser apagado. */
function fakeExec(respostas: { pkexec?: Partial<ExecResult>; pkcheck?: Array<Partial<ExecResult>> }): LinuxAdminDeps['exec'] & { calls: Call[] } {
  const calls: Call[] = []
  const checks = [...(respostas.pkcheck ?? [])]
  const exec = async (file: string, args: string[], timeoutMs: number): Promise<ExecResult> => {
    const call: Call = { file, args, timeoutMs }
    if (file === 'pkexec' && args[1] === 'run') call.script = readFileSync(args[2], 'utf8')
    calls.push(call)
    const r = file === 'pkcheck' ? (checks.length > 1 ? checks.shift() : checks[0]) ?? {} : respostas.pkexec ?? {}
    return { code: 0, stderr: '', timedOut: false, stdout: '', ...r }
  }
  return Object.assign(exec, { calls })
}

const deps = (exec: LinuxAdminDeps['exec'], extra: Partial<LinuxAdminDeps> = {}): LinuxAdminDeps => ({
  exec, tmpRoot, helperExists: () => true, uid: () => 1000, pid: 4242, esperar: async () => undefined, ...extra
})

describe('runAsAdminLinux (pkexec + ajudante)', () => {
  it('roda pkexec ajudante run <script>, devolve a saída e apaga a pasta', async () => {
    const exec = fakeExec({ pkexec: { stdout: 'sda: PASSED\n\n' } })
    const r = await runAsAdminLinux({ script: 'smartctl -H /dev/sda', motivo: 'disco' }, deps(exec))
    expect(r).toEqual({ ok: true, text: 'sda: PASSED' })
    expect(exec.calls[0].file).toBe('pkexec')
    expect(exec.calls[0].args.slice(0, 2)).toEqual([ADMIN_HELPER_PATH, 'run'])
    expect(path.basename(exec.calls[0].args[2])).toBe('script.sh')
    expect(exec.calls[0].script).toBe('smartctl -H /dev/sda')
    expect(exec.calls[0].timeoutMs).toBe(120_000)
    expect(readdirSync(tmpRoot)).toEqual([])
  })

  it('o script é gravado só para o dono (0600) numa pasta só dele', async () => {
    let modo = 0
    const exec = async (_f: string, args: string[]): Promise<ExecResult> => {
      modo = statSync(args[2]).mode & 0o777
      return { code: 0, stderr: '', timedOut: false, stdout: 'ok' }
    }
    await runAsAdminLinux({ script: 'id', motivo: 'm' }, deps(exec))
    // No Windows o NTFS não guarda o modo POSIX; no Linux tem que ser 0600.
    if (process.platform !== 'win32') expect(modo).toBe(0o600)
  })

  it('app aberto bloqueado (NoNewPrivs): não chama o pkexec nem diz que o usuário recusou', async () => {
    const exec = fakeExec({ pkexec: { code: 127 } })
    const r = await runAsAdminLinux({ script: 'id', motivo: 'm' }, deps(exec, { semNovosPrivilegios: () => true }))
    expect(r.ok).toBe(false)
    expect(r.text).toContain('NÃO recusou')
    expect(r.text).not.toContain('O usuário recusou')
    expect(exec.calls).toHaveLength(0)
    expect(readdirSync(tmpRoot)).toEqual([])
    const s = await definirAdminSemSenha(true, deps(fakeExec({ pkcheck: [{ code: 1 }] }), { semNovosPrivilegios: () => true }))
    expect(s).toMatchObject({ ok: false, estado: 'desligado' })
    expect(s.cancelado).toBeUndefined()
  })

  it('senha cancelada (126/127 do pkexec) = recusa, sem nova tentativa', async () => {
    for (const code of [126, 127]) {
      const r = await runAsAdminLinux({ script: 'x', motivo: 'm' }, deps(fakeExec({ pkexec: { code } })))
      expect(r.ok).toBe(false)
      expect(r.text).toMatch(/recusou a senha/)
      expect(r.text).toMatch(/Não tente de novo/)
    }
  })

  it('tempo esgotado devolve a saída parcial; erro do ajudante devolve a mensagem dele', async () => {
    const t = await runAsAdminLinux({ script: 'x', motivo: 'm', timeout_s: 5 }, deps(fakeExec({ pkexec: { code: null, timedOut: true, stdout: 'parte 1' } })))
    expect(t.text).toMatch(/^Tempo esgotado \(5 s\)/)
    expect(t.text).toContain('parte 1')
    const e = await runAsAdminLinux({ script: 'x', motivo: 'm' }, deps(fakeExec({ pkexec: { code: 2, stderr: 'agent-code-admin: o script não pertence a quem chamou\n' } })))
    expect(e).toEqual({ ok: false, text: 'Não foi possível rodar como administrador: agent-code-admin: o script não pertence a quem chamou' })
  })

  it('saída grande cortada no fim, como no Windows', async () => {
    const r = await runAsAdminLinux({ script: 'x', motivo: 'm' }, deps(fakeExec({ pkexec: { stdout: 'z'.repeat(ADMIN_OUTPUT_MAX + 3) } })))
    expect(r.text).toMatch(/^\[saída cortada/)
  })

  it('sem o ajudante instalado: diz o que falta e não chama o pkexec', async () => {
    const exec = fakeExec({})
    const r = await runAsAdminLinux({ script: 'x', motivo: 'm' }, deps(exec, { helperExists: () => false }))
    expect(r.ok).toBe(false)
    expect(r.text).toMatch(/não está instalado/)
    expect(exec.calls).toHaveLength(0)
  })

  it('runAsAdmin no Linux despacha para o pkexec', async () => {
    const exec = fakeExec({ pkexec: { stdout: 'root' } })
    const r = await runAsAdmin({ script: 'whoami', motivo: 'm' }, { platform: 'linux', exec, tmpRoot, linux: { helperExists: () => true } })
    expect(r).toEqual({ ok: true, text: 'root' })
    expect(exec.calls[0].file).toBe('pkexec')
  })
})

describe('acesso de administrador sem senha (regra polkit)', () => {
  it('estado real pelo pkcheck: 0 ligado, 1/2 desligado, resto (ou sem ajudante) indisponível', async () => {
    const exec = fakeExec({ pkcheck: [{ code: 0 }] })
    expect(await lerAdminSemSenha(deps(exec))).toBe('ligado')
    expect(exec.calls[0]).toMatchObject({ file: 'pkcheck', args: ['--action-id', ADMIN_POLKIT_ACTION, '--process', '4242'] })
    expect(await lerAdminSemSenha(deps(fakeExec({ pkcheck: [{ code: 2 }] })))).toBe('desligado')
    expect(await lerAdminSemSenha(deps(fakeExec({ pkcheck: [{ code: 1 }] })))).toBe('desligado')
    expect(await lerAdminSemSenha(deps(fakeExec({ pkcheck: [{ code: null }] })))).toBe('indisponivel')
    expect(await lerAdminSemSenha(deps(fakeExec({}), { helperExists: () => false }))).toBe('indisponivel')
  })

  it('ligar: pkexec ajudante enable <uid do usuário> e confirma pelo pkcheck (espera o polkit reler)', async () => {
    const exec = fakeExec({ pkcheck: [{ code: 2 }, { code: 0 }] })
    const r = await definirAdminSemSenha(true, deps(exec))
    expect(r).toEqual({ ok: true, estado: 'ligado', mensagem: 'Acesso de administrador ligado.' })
    expect(exec.calls[0]).toMatchObject({ file: 'pkexec', args: [ADMIN_HELPER_PATH, 'enable', '1000'] })
  })

  it('desligar: disable <uid>', async () => {
    const exec = fakeExec({ pkcheck: [{ code: 2 }] })
    const r = await definirAdminSemSenha(false, deps(exec))
    expect(r.ok).toBe(true)
    expect(r.estado).toBe('desligado')
    expect(exec.calls[0].args).toEqual([ADMIN_HELPER_PATH, 'disable', '1000'])
  })

  it('senha cancelada não é erro: cancelado, estado relido, nada mudou', async () => {
    const r = await definirAdminSemSenha(true, deps(fakeExec({ pkexec: { code: 126 }, pkcheck: [{ code: 2 }] })))
    expect(r).toEqual({ ok: false, cancelado: true, estado: 'desligado', mensagem: 'Senha cancelada. Nada mudou.' })
  })

  it('root ou uid inválido: recusa sem chamar o pkexec', async () => {
    for (const uid of [0, -1, Number.NaN]) {
      const exec = fakeExec({ pkcheck: [{ code: 2 }] })
      const r = await definirAdminSemSenha(true, deps(exec, { uid: () => uid }))
      expect(r.ok).toBe(false)
      expect(exec.calls.some((c) => c.file === 'pkexec')).toBe(false)
    }
  })

  it('o sistema não confirma: ok false com o estado lido', async () => {
    const r = await definirAdminSemSenha(true, deps(fakeExec({ pkcheck: [{ code: 2 }] })))
    expect(r).toMatchObject({ ok: false, estado: 'desligado' })
  })
})

describe('descrição da ferramenta por sistema', () => {
  it('Linux fala de bash e senha do sistema, nunca de PowerShell/UAC; Windows continua igual', () => {
    const linux = adminRunTool('linux')
    expect(linux.description).toMatch(/bash/)
    expect(linux.description).toMatch(/senha do sistema/)
    expect(linux.description).not.toMatch(/PowerShell|UAC/)
    expect(linux.schema.script.description).toMatch(/bash/)
    expect(adminRunTool('windows').description).toBe(ADMIN_RUN_DESCRIPTION)
  })
})
