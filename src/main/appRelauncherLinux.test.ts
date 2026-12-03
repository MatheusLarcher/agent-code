import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { armAppRelauncher, type RelaunchOptions } from './appRelauncher'
import { armLinuxRelauncher, LINUX_RELAUNCH_WATCHER, type LinuxRelaunchDeps } from './appRelauncherLinux'

const OPCOES: RelaunchOptions = {
  packaged: true, appRoot: '/opt/Agent Code/resources/app.asar', resourcesPath: '/opt/Agent Code/resources',
  userData: '/home/u/.config/agent-code', executable: '/opt/Agent Code/agent-code', pid: 4242, createdAt: 1_700_000_000_000
}

function fakeDeps(falhaSpawn = false): LinuxRelaunchDeps & { spawns: Array<{ cmd: string; args: string[]; opts: Record<string, unknown> }> } {
  const spawns: Array<{ cmd: string; args: string[]; opts: Record<string, unknown> }> = []
  const spawn = ((cmd: string, args: string[], opts: Record<string, unknown>) => {
    spawns.push({ cmd, args, opts })
    const child = Object.assign(new EventEmitter(), { unref: () => undefined })
    setImmediate(() => (falhaSpawn ? child.emit('error', new Error('ENOENT /bin/sh')) : child.emit('spawn')))
    return child
  }) as unknown as LinuxRelaunchDeps['spawn']
  return { spawn, executavel: async (p) => p.startsWith('/opt/') || p.endsWith('.AppImage'), env: { HOME: '/home/u', APPDIR: '/tmp/.mount_x', APPIMAGE: '/a.AppImage' }, spawns }
}

describe('relançamento no Linux', () => {
  it('arm não solta nada; commit solta o vigia sh destacado que espera o pid e abre o executável', async () => {
    const deps = fakeDeps()
    const armado = await armLinuxRelauncher(OPCOES, deps)
    expect(deps.spawns).toHaveLength(0)
    await armado.commit()
    expect(deps.spawns).toHaveLength(1)
    const s = deps.spawns[0]
    expect(s.cmd).toBe('/bin/sh')
    expect(s.args).toEqual(['-c', LINUX_RELAUNCH_WATCHER, 'agent-code-restart', '4242', '600', '/opt/Agent Code/agent-code'])
    expect(s.opts).toMatchObject({ detached: true, stdio: 'ignore' })
    expect(s.opts.env).toEqual({ HOME: '/home/u' })
  })

  it('AppImage: relança o arquivo .AppImage, não o binário montado', async () => {
    const deps = fakeDeps()
    await (await armLinuxRelauncher({ ...OPCOES, appImage: '/home/u/Apps/Agent-Code.AppImage' }, deps)).commit()
    expect(deps.spawns[0].args.at(-1)).toBe('/home/u/Apps/Agent-Code.AppImage')
  })

  it('cancel antes do commit: nada é solto e o commit depois é recusado', async () => {
    const deps = fakeDeps()
    const armado = await armLinuxRelauncher(OPCOES, deps)
    await armado.cancel()
    await expect(armado.commit()).rejects.toThrow(/cancelado/)
    expect(deps.spawns).toHaveLength(0)
  })

  it('recusa: em desenvolvimento, sem identidade do processo, executável ausente ou spawn que falha', async () => {
    await expect(armLinuxRelauncher({ ...OPCOES, packaged: false }, fakeDeps())).rejects.toThrow(/só existe no app instalado/)
    await expect(armLinuxRelauncher({ ...OPCOES, createdAt: null }, fakeDeps())).rejects.toThrow(/Identidade/)
    await expect(armLinuxRelauncher({ ...OPCOES, executable: '/usr/bin/sumiu' }, fakeDeps())).rejects.toThrow(/não encontrado/)
    const armado = await armLinuxRelauncher(OPCOES, fakeDeps(true))
    await expect(armado.commit()).rejects.toThrow(/ENOENT/)
  })

  it('o vigia não interpola nada: pid, limite e comando chegam como argumentos posicionais', () => {
    expect(LINUX_RELAUNCH_WATCHER).toContain('kill -0 "$pid"')
    expect(LINUX_RELAUNCH_WATCHER).toContain('exec "$@"')
    expect(LINUX_RELAUNCH_WATCHER).not.toMatch(/4242|agent-code\b(?!-)/)
  })

  it('Mac continua recusado', async () => {
    await expect(armAppRelauncher(OPCOES, 'darwin')).rejects.toThrow(/somente no Windows e no Linux/)
  })
})
