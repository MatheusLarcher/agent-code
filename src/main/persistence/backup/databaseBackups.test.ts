// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PostgresConnectionDraft } from '../../../shared/ipc'
import { commitBackup, type BackupMeta } from './backupFiles'
import { DatabaseBackups } from './databaseBackups'
import { PgToolAbortedError } from './pgTools'

const draft: PostgresConnectionDraft = { host: '127.0.0.1', port: 45432, user: 'agentcode', password: 'x', maintenanceDatabase: 'postgres', tlsMode: 'disable', ca: '' }

let root: string
let backups: DatabaseBackups | null = null
const logs: string[] = []

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-daily-'))
  logs.length = 0
})
afterEach(async () => {
  backups?.dispose()
  backups = null
  await rm(root, { recursive: true, force: true })
})

function make(active: boolean, now = Date.now()): DatabaseBackups {
  backups = new DatabaseBackups({
    binDir: () => 'bin',
    backupsDir: () => join(root, 'backups'),
    tempDir: () => join(root, 'tmp'),
    appVersion: 't',
    activeSource: async () => (active ? { side: 'local', draft } : null),
    sides: async () => ({ activeSide: 'local', cloudEnabled: false }),
    log: (line) => logs.push(line),
    changed: () => undefined,
    now: () => now,
    machine: 'pc-empresa'
  })
  return backups
}

async function existingDaily(createdAt: Date, machine: string | null = 'PC-EMPRESA'): Promise<void> {
  const file = `2026-10-07_0900_${machine ? `${machine}_` : ''}local_diario.dump`
  const temp = join(root, 'x.dump')
  await writeFile(temp, 'PGDMP')
  await commitBackup(join(root, 'backups'), temp, {
    version: 1, file, createdAt: createdAt.toISOString(), side: 'local', reason: 'diario', appVersion: 't',
    conversations: 1, lastUpdate: null, sizeBytes: 5, tables: {}, serverVersion: null,
    ...(machine ? { machine } : {})
  } satisfies BackupMeta)
}

async function dailyRuns(): Promise<boolean> {
  const service = make(true)
  const create = vi.spyOn(service, 'create').mockResolvedValue({} as BackupMeta)
  service.startDaily(1)
  await new Promise((resolve) => setTimeout(resolve, 80))
  return create.mock.calls.length > 0
}

describe('backup diário', () => {
  it('sem diário nas últimas 24 h: roda em segundo plano, do lado em uso', async () => {
    const service = make(true)
    const create = vi.spyOn(service, 'create').mockResolvedValue({} as BackupMeta)
    service.startDaily(1)
    await vi.waitFor(() => expect(create).toHaveBeenCalledWith({ side: 'local', draft }, 'diario', expect.any(AbortSignal)))
  })

  it('diário de menos de 24 h: não roda; banco fora do ar (sem lado em uso): não roda', async () => {
    await existingDaily(new Date(Date.now() - 3 * 60 * 60 * 1000))
    const recent = make(true)
    const create = vi.spyOn(recent, 'create')
    recent.startDaily(1)
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(create).not.toHaveBeenCalled()
    recent.dispose()

    await rm(join(root, 'backups'), { recursive: true, force: true })
    const offline = make(false)
    const createOffline = vi.spyOn(offline, 'create')
    offline.startDaily(1)
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(createOffline).not.toHaveBeenCalled()
  })

  it('diário recente de OUTRO PC (mesma pasta no OneDrive) não conta: este PC faz o seu', async () => {
    await existingDaily(new Date(Date.now() - 3 * 60 * 60 * 1000), 'MATHEUS-NOTE')
    expect(await dailyRuns()).toBe(true)
  })

  it('diário antigo sem máquina registrada não conta: o PC faz o primeiro com o nome dele', async () => {
    await existingDaily(new Date(Date.now() - 3 * 60 * 60 * 1000), null)
    expect(await dailyRuns()).toBe(true)
  })

  it('uma troca/restauração começando cancela o diário em curso (refeito depois)', async () => {
    const service = make(true)
    let started!: () => void
    const running = new Promise<void>((resolve) => (started = resolve))
    vi.spyOn(service, 'create').mockImplementation((_source, _reason, signal) => {
      started()
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new PgToolAbortedError())))
    })
    service.startDaily(1)
    await running
    await service.cancelDaily()
    expect(logs.at(-1)).toMatch(/backup diário: cancelado/)
  })
})

describe('backups de antes da transição (pasta antiga)', () => {
  async function oldDump(dir: string, file: string, createdAt: string): Promise<void> {
    const temp = join(root, `${file}.tmp`)
    await writeFile(temp, 'PGDMP')
    await commitBackup(dir, temp, {
      version: 1, file, createdAt, side: 'local', reason: 'diario', appVersion: 't',
      conversations: 1, lastUpdate: null, sizeBytes: 5, tables: {}, serverVersion: null, machine: 'PC-EMPRESA'
    } satisfies BackupMeta)
  }

  function withLegacy(): DatabaseBackups {
    backups = new DatabaseBackups({
      binDir: () => 'bin',
      backupsDir: () => join(root, 'backups'),
      legacyBackupsDir: () => join(root, 'antiga', 'backups'),
      tempDir: () => join(root, 'tmp'),
      appVersion: 't',
      activeSource: async () => null,
      sides: async () => ({ activeSide: 'local', cloudEnabled: false }),
      log: (line) => logs.push(line),
      changed: () => undefined
    })
    return backups
  }

  it('aparecem na lista, do mais novo para o mais antigo, e são lidos e apagados na pasta em que estão', async () => {
    const antigo = '2026-10-05_0900_PC-EMPRESA_local_diario.dump'
    const novo = '2026-10-07_0900_PC-EMPRESA_local_diario.dump'
    await oldDump(join(root, 'antiga', 'backups'), antigo, '2026-10-05T12:00:00.000Z')
    await oldDump(join(root, 'backups'), novo, '2026-10-07T12:00:00.000Z')
    const service = withLegacy()

    const list = await service.list()
    expect(list.items.map((item) => item.file)).toEqual([novo, antigo])
    expect(list.dir).toBe(join(root, 'backups'))
    expect((await service.read(antigo)).path).toBe(join(root, 'antiga', 'backups', antigo))
    expect((await service.read(novo)).path).toBe(join(root, 'backups', novo))

    await service.remove(antigo)
    expect((await service.list()).items.map((item) => item.file)).toEqual([novo])
  })

  it('só com backups na pasta antiga, é ela a pasta mostrada', async () => {
    const antigo = '2026-10-05_0900_PC-EMPRESA_local_diario.dump'
    await oldDump(join(root, 'antiga', 'backups'), antigo, '2026-10-05T12:00:00.000Z')
    const list = await withLegacy().list()
    expect(list.items).toHaveLength(1)
    expect(list.dir).toBe(join(root, 'antiga', 'backups'))
  })
})
