// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateBackup } from '../generator'
import { fakeDeps, fakeInstallation } from '../generatorTestKit'
import { inspectBackupFiles } from './inspect'
import { exists, readJournal, swap, writeJournal, type RestoreJournal } from './journal'
import { recoverInterruptedRestore, restoreBackup } from './restore'
import { RestoreError, type RestoreDeps } from './types'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'agent-code-restauracao-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function journalWith(target: string, replacement: string, state: RestoreJournal['state']): Promise<string> {
  const workDir = join(root, 'trabalho')
  const journal: RestoreJournal = { id: 'x', state: 'em-curso', startedAt: '', root: join(workDir, 'x'), swaps: [], keys: null, aux: [] }
  await swap(workDir, journal, target, replacement)
  journal.state = state
  await writeJournal(workDir, journal)
  return workDir
}

describe('recuperação de uma restauração interrompida', () => {
  it('antes do banco: devolve a pasta de antes e apaga o diário', async () => {
    const target = join(root, 'memorias')
    await mkdir(target)
    await writeFile(join(target, 'a.md'), 'original')
    const replacement = join(root, 'novo')
    await mkdir(replacement)
    await writeFile(join(replacement, 'a.md'), 'do backup')
    const workDir = await journalWith(target, replacement, 'em-curso')
    expect(await readFile(join(target, 'a.md'), 'utf8')).toBe('do backup')

    expect(await recoverInterruptedRestore({ workDir: () => workDir, sources: () => ({}) as never, writeKey: vi.fn(), log: () => undefined })).toBe('desfeita')
    expect(await readFile(join(target, 'a.md'), 'utf8')).toBe('original')
    expect(await readJournal(workDir)).toBeNull()
  })

  it('depois do banco: mantém o restaurado e só limpa a sobra', async () => {
    const target = join(root, 'cofre.json')
    await writeFile(target, 'original')
    const replacement = join(root, 'novo.json')
    await writeFile(replacement, 'do backup')
    const workDir = await journalWith(target, replacement, 'concluida')
    expect(await recoverInterruptedRestore({ workDir: () => workDir, sources: () => ({}) as never, writeKey: vi.fn(), log: () => undefined })).toBe('concluida')
    expect(await readFile(target, 'utf8')).toBe('do backup')
    expect(await exists(join(workDir, 'x'))).toBe(false)
  })

  it('sem diário: nada a fazer', async () => {
    expect(await recoverInterruptedRestore({ workDir: () => join(root, 'vazio'), sources: () => ({}) as never, writeKey: vi.fn(), log: () => undefined })).toBe('nada')
  })
})

describe('inspeção e recusas da restauração', () => {
  async function backup(): Promise<string[]> {
    const sources = await fakeInstallation(join(root, 'instalacao'))
    return (await generateBackup(fakeDeps(sources, join(root, 'tmp')))).map((item) => item.file)
  }

  it('lê grupos, computador e contagens; o mesmo arquivo duas vezes é recusado', async () => {
    const files = await backup()
    const deps = { workDir: () => join(root, 'abrir'), backupKey: () => null }
    const inspection = await inspectBackupFiles(deps, files)
    expect(inspection.groups.sort()).toEqual(['conversas', 'extras', 'memorias-cofre'])
    expect(inspection.files.every((file) => file.machine === 'pc-de-exemplo' && !file.error)).toBe(true)
    expect(inspection.files.find((file) => file.archive === 'conversas')?.counts).toMatchObject({ conversations: 2, attachments: 1 })

    const twice = await inspectBackupFiles(deps, [files[0], files[0]])
    expect(twice.groups).toEqual([])
    expect(twice.files[1].error).toMatch(/mesmo tipo/)
  })

  it('arquivo que não é backup: erro legível, sem exceção', async () => {
    const fake = join(root, 'nada.zip')
    await writeFile(fake, 'isto não é um zip')
    const inspection = await inspectBackupFiles({ workDir: () => root, backupKey: () => null }, [fake])
    expect(inspection.files[0].error).toBeTruthy()
    expect(inspection.groups).toEqual([])
  })

  it('banco na nuvem ou grupo sem o arquivo dele: recusa antes de mexer em qualquer coisa', async () => {
    const files = await backup()
    const calls: string[] = []
    const deps = {
      workDir: () => join(root, 'trabalho'),
      backupKey: () => null,
      assertIdle: () => void calls.push('idle'),
      cancelBackupRoutine: () => void calls.push('cancel'),
      resumeBackupRoutine: () => void calls.push('resume'),
      isCloud: async () => true,
      drainAndHold: async () => void calls.push('hold'),
      createSafetyBackup: async () => (calls.push('safety'), []),
      log: () => undefined
    } as unknown as RestoreDeps
    const cloud = await restoreBackup(deps, { files, groups: ['conversas'] }).catch((e: unknown) => e)
    expect(cloud).toBeInstanceOf(RestoreError)
    expect((cloud as Error).message).toMatch(/banco deste computador/)
    expect(calls).not.toContain('hold')
    expect(calls).not.toContain('safety')

    const conversas = files.filter((file) => file.includes('-conversas'))
    const missing = await restoreBackup(deps, { files: conversas, groups: ['memorias-cofre'] }).catch((e: unknown) => e)
    expect((missing as Error).message).toMatch(/Falta o arquivo Restante/)
  })
})
