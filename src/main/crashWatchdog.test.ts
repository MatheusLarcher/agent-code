// @vitest-environment node
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MAX_AUTO_RESTARTS, RESTART_WINDOW_MS, WATCHDOG_DIR, WATCHDOG_SCRIPT, allowAutoRestart } from './crashWatchdog'

const dirs: string[] = []
const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'watchdog-'))
  dirs.push(dir)
  mkdirSync(join(dir, WATCHDOG_DIR))
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('allowAutoRestart', () => {
  it('libera até o máximo na janela e depois recusa; fora da janela, libera de novo', () => {
    const dir = tmp()
    for (let i = 0; i < MAX_AUTO_RESTARTS; i++) expect(allowAutoRestart(dir, 1_000 + i)).toBe(true)
    expect(allowAutoRestart(dir, 2_000)).toBe(false)
    expect(allowAutoRestart(dir, 1_000 + RESTART_WINDOW_MS + MAX_AUTO_RESTARTS)).toBe(true)
  })
})

// O vigia de verdade, em Node, contra um pid que já morreu.
describe.skipIf(process.platform === 'win32')('WATCHDOG_SCRIPT', () => {
  async function run(dir: string, opts: { clean?: boolean; history?: number[] }): Promise<boolean> {
    const base = join(dir, WATCHDOG_DIR)
    const dead = spawn(process.execPath, ['-e', '0'])
    await new Promise((resolve) => dead.on('exit', resolve))
    const marker = join(base, `clean-${dead.pid}`)
    const history = join(base, 'restarts.json')
    const launched = join(dir, 'launched')
    const launcher = join(dir, 'launch.sh')
    writeFileSync(launcher, `#!/bin/sh\ntouch "${launched}"\n`)
    chmodSync(launcher, 0o755)
    if (opts.clean) writeFileSync(marker, '')
    if (opts.history) writeFileSync(history, JSON.stringify(opts.history))
    const watcher = spawn(
      process.execPath,
      ['-e', WATCHDOG_SCRIPT, String(dead.pid), marker, history, String(MAX_AUTO_RESTARTS), String(RESTART_WINDOW_MS), '50', launcher],
      { stdio: 'ignore' }
    )
    await new Promise((resolve) => setTimeout(resolve, 2_500))
    watcher.kill()
    return existsSync(launched)
  }

  it('reabre o app quando o pid some sem o marcador de saída normal', async () => {
    expect(await run(tmp(), {})).toBe(true)
  })
  it('não reabre quando o app saiu normalmente (marcador)', async () => {
    expect(await run(tmp(), { clean: true })).toBe(false)
  })
  it('desiste quando já reabriu demais na janela', async () => {
    const now = Date.now()
    expect(await run(tmp(), { history: [now - 3, now - 2, now - 1] })).toBe(false)
  })
})
