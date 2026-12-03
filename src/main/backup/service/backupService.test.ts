// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKUP_DAILY_MS, BACKUP_IDLE_MS, BACKUP_MIN_GAP_MS, BACKUP_SNOOZE_LIMIT_MS } from '../../../shared/backup'
import type { PassphraseKey } from '../../memory/vaultPassphrase'
import { BackupError } from '../errors'
import type { GeneratedArchive } from '../generator'
import type { BackupArchive } from '../inventory'
import { BackupService, type BackupServiceDeps } from './backupService'
import { backupFileName, parseBackupName } from './names'

let root = ''
let now = Date.parse('2026-12-03T12:00:00')
const hashes: Record<BackupArchive, string> = { conversas: 'a'.repeat(64), restante: 'b'.repeat(64) }
let fingerprint = 'fp-1'
let failGenerate: Error | null = null
let key: PassphraseKey | null = null
const logs: string[] = []
let generated = 0

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agent-backup-servico-'))
  now = Date.parse('2026-12-03T12:00:00')
  hashes.conversas = 'a'.repeat(64)
  hashes.restante = 'b'.repeat(64)
  fingerprint = 'fp-1'
  failGenerate = null
  key = null
  logs.length = 0
  generated = 0
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const dirs = () => ({ padrao: join(root, 'Documentos', 'Agent Code Backups'), antes: join(root, 'local', 'antes'), tmp: join(root, 'tmp') })

function make(extra: Partial<BackupServiceDeps> = {}): BackupService {
  const d = dirs()
  return new BackupService({
    async generate({ signal }) {
      signal?.throwIfAborted()
      if (failGenerate) throw failGenerate
      generated += 1
      mkdirSync(d.tmp, { recursive: true })
      return (['conversas', 'restante'] as BackupArchive[]).map((archive): GeneratedArchive => {
        const file = join(d.tmp, `${archive}-${generated}.zip`)
        writeFileSync(file, `zip ${archive} ${hashes[archive]}`)
        return { archive, file, sizeBytes: 10, manifest: { contentHash: hashes[archive] } as GeneratedArchive['manifest'] }
      })
    },
    backupKey: () => key,
    passwordStatus: async () => ({ set: key !== null, canStore: true }),
    defaultDir: () => d.padrao,
    safetyDir: () => d.antes,
    stateFile: () => join(root, 'userData', 'backup-estado.json'),
    machine: 'pc-teste',
    fingerprint: async () => fingerprint,
    isEmptyInstall: async () => true,
    changed: () => undefined,
    log: (line) => logs.push(line),
    encrypt: async (source, target) => {
      writeFileSync(`${target}.partial`, `cifrado:${readFileSync(source, 'utf8')}`)
      rmSync(target, { force: true })
      writeFileSync(target, readFileSync(`${target}.partial`))
      rmSync(`${target}.partial`)
    },
    now: () => now,
    ...extra
  })
}

const files = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : [])

describe('nomes', () => {
  it('gera e lê de volta o nome do arquivo', () => {
    const name = backupFileName(now, 'PC-TESTE', 'conversas', true)
    expect(name).toBe('AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip.acenc')
    expect(parseBackupName(name)).toMatchObject({ archive: 'conversas', date: '2026-12-03', machine: 'PC-TESTE', encrypted: true })
    expect(parseBackupName('../AgentCode-backup-2026-12-03_PC-conversas.zip')).toBeNull()
  })
})

describe('gravação no destino', () => {
  it('sem pasta escolhida grava os dois na padrão, sem .partial e sem temporário', async () => {
    const service = make()
    await service.init()
    await service.runNow()
    expect(files(dirs().padrao)).toEqual([
      'AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip',
      'AgentCode-backup-2026-12-03_PC-TESTE-restante.zip'
    ])
    expect(files(dirs().tmp)).toEqual([])
    const status = await service.status()
    expect(status.health).toBe('em-dia')
    expect(status.usingDefault).toBe(true)
    expect(status.notice?.kind).toBe('sem-destino')
  })

  it('só regrava o arquivo cujo conteúdo mudou', async () => {
    const service = make()
    await service.runNow()
    now += BACKUP_DAILY_MS + 1000
    hashes.restante = 'c'.repeat(64)
    await service.runNow()
    expect(files(dirs().padrao)).toEqual([
      'AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip',
      'AgentCode-backup-2026-12-03_PC-TESTE-restante.zip',
      'AgentCode-backup-2026-12-04_PC-TESTE-restante.zip'
    ])
    expect((await service.status()).lastSuccessAt).toBe(new Date(now).toISOString())
  })

  it('com senha grava .zip.acenc e tira o .zip do mesmo dia', async () => {
    const service = make()
    await service.runNow()
    key = { key: Buffer.alloc(32), salt: 'x' } as unknown as PassphraseKey
    await service.runNow()
    expect(files(dirs().padrao)).toEqual([
      'AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip.acenc',
      'AgentCode-backup-2026-12-03_PC-TESTE-restante.zip.acenc'
    ])
  })

  it('falha no meio não deixa .partial nem apaga o backup anterior, e vira aviso', async () => {
    const service = make({
      encrypt: async (_source, target) => {
        writeFileSync(`${target}.partial`, 'metade')
        rmSync(`${target}.partial`)
        throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' })
      }
    })
    await service.runNow()
    key = { key: Buffer.alloc(32), salt: 'x' } as unknown as PassphraseKey
    await expect(service.runNow()).rejects.toThrow('Não há espaço livre')
    expect(files(dirs().padrao)).toEqual([
      'AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip',
      'AgentCode-backup-2026-12-03_PC-TESTE-restante.zip'
    ])
    const status = await service.status()
    expect(status.health).toBe('falhou')
    expect(status.notice).toMatchObject({ kind: 'falhando', snoozable: true })
  })

  it('erro do gerador chega à tela com a frase dele', async () => {
    failGenerate = new BackupError('SEM_BANCO', 'O banco de dados não está pronto.')
    const service = make()
    await expect(service.runNow()).rejects.toThrow('O banco de dados não está pronto.')
    expect((await service.status()).lastError?.message).toBe('O banco de dados não está pronto.')
  })
})

describe('retenção', () => {
  it('guarda os 7 mais recentes de cada arquivo deste PC; outros PCs ficam', async () => {
    const service = make()
    mkdirSync(dirs().padrao, { recursive: true })
    writeFileSync(join(dirs().padrao, 'AgentCode-backup-2026-01-01_OUTRO-PC-conversas.zip'), 'x')
    for (let day = 0; day < 9; day++) {
      hashes.conversas = String(day).repeat(64)
      await service.runNow()
      now += BACKUP_DAILY_MS
    }
    const all = files(dirs().padrao)
    expect(all.filter((name) => name.includes('PC-TESTE-conversas'))).toHaveLength(7)
    expect(all.filter((name) => name.includes('PC-TESTE-restante'))).toEqual(['AgentCode-backup-2026-12-03_PC-TESTE-restante.zip'])
    expect(all).toContain('AgentCode-backup-2026-01-01_OUTRO-PC-conversas.zip')
    expect(all).toContain('AgentCode-backup-2026-12-11_PC-TESTE-conversas.zip')
    expect(all).not.toContain('AgentCode-backup-2026-12-03_PC-TESTE-conversas.zip')
  })
})

describe('pasta escolhida', () => {
  it('ao escolher, leva todos os backups para a nova e passa a gravar lá', async () => {
    const service = make()
    await service.runNow()
    const nuvem = join(root, 'OneDrive', 'Backups')
    mkdirSync(nuvem, { recursive: true })
    await service.chooseDestination(nuvem)
    expect(files(dirs().padrao)).toEqual([])
    expect(files(nuvem)).toHaveLength(2)
    const status = await service.status()
    expect(status).toMatchObject({ destination: nuvem, chosen: nuvem, usingDefault: false, notice: null })
  })

  it('pasta que não aceita gravação é recusada sem mexer em nada', async () => {
    const service = make()
    await service.runNow()
    await expect(service.chooseDestination(join(root, 'nao-existe'))).rejects.toThrow('Escolha outra')
    expect(files(dirs().padrao)).toHaveLength(2)
  })

  it('escolhida inacessível: grava na padrão com aviso; quando volta, leva o que ficou', async () => {
    const service = make()
    const nuvem = join(root, 'OneDrive', 'Backups')
    mkdirSync(nuvem, { recursive: true })
    await service.chooseDestination(nuvem)
    rmSync(join(root, 'OneDrive'), { recursive: true })
    await service.runNow()
    expect(files(dirs().padrao)).toHaveLength(2)
    expect((await service.status()).notice?.kind).toBe('destino-inacessivel')
    mkdirSync(nuvem, { recursive: true })
    now += BACKUP_DAILY_MS
    hashes.conversas = 'd'.repeat(64)
    await service.runNow()
    expect(files(dirs().padrao)).toEqual([])
    expect(files(nuvem)).toHaveLength(3)
    expect((await service.status()).notice).toBeNull()
  })
})

describe('faixa de aviso', () => {
  it('"sem pasta" pode ser adiada por 7 dias', async () => {
    const service = make()
    await service.runNow()
    expect((await service.snooze()).notice).toBeNull()
    now += 8 * BACKUP_DAILY_MS
    fingerprint = 'fp-1'
    expect((await service.status()).notice?.kind).toBe('falhando')
  })

  it('falha com o último backup bom mais velho que 3 dias não pode ser adiada', async () => {
    const service = make()
    await service.runNow()
    now += BACKUP_SNOOZE_LIMIT_MS + 1000
    failGenerate = new Error('x')
    await service.runNow().catch(() => undefined)
    const status = await service.snooze()
    expect(status.notice).toMatchObject({ kind: 'falhando', snoozable: false })
  })
})

describe('rotina automática', () => {
  it('nunca houve backup: roda o diário na primeira conferência', async () => {
    const service = make()
    expect(await service.tick()).toBe('diario')
    expect(generated).toBe(1)
  })

  it('dados parados: 30 min sem mudar, diferentes do último backup e 3 h desde o último deste tipo', async () => {
    const service = make()
    await service.runNow()
    fingerprint = 'fp-2'
    expect(await service.tick()).toBeNull()
    now += BACKUP_IDLE_MS - 1000
    expect(await service.tick()).toBeNull()
    now += 2000
    expect(await service.tick()).toBe('dados-parados')
    fingerprint = 'fp-3'
    await service.tick()
    now += BACKUP_IDLE_MS + 1000
    expect(await service.tick()).toBeNull()
    now += BACKUP_MIN_GAP_MS
    expect(await service.tick()).toBe('dados-parados')
  })

  it('o diário roda depois de 24 h mesmo sem mudança; pausado, nada roda', async () => {
    const service = make()
    await service.runNow()
    now += BACKUP_DAILY_MS + 1
    service.pause()
    expect(await service.tick()).toBeNull()
    service.resume()
    expect(await service.tick()).toBe('diario')
  })

  it('um backup por vez: chamadas juntas recebem a mesma execução', async () => {
    const service = make()
    await Promise.all([service.runNow(), service.runNow(), service.tick()])
    expect(generated).toBe(1)
  })
})

describe('backup de antes da restauração', () => {
  it('fica na pasta local, fora da conta dos 7, guarda 3 conjuntos e não conta como backup da rotina', async () => {
    const service = make()
    for (let i = 0; i < 4; i++) {
      await service.createSafetyBackup()
      now += 60_000
    }
    expect(files(dirs().antes)).toHaveLength(6)
    expect(files(dirs().padrao)).toEqual([])
    expect((await service.status()).health).toBe('nunca')
    const list = await service.list()
    expect(list.sets.every((set) => set.beforeRestore)).toBe(true)
    await service.remove(list.sets[0].id)
    expect(files(dirs().antes)).toHaveLength(4)
  })
})

describe('lista, remoção e boas-vindas', () => {
  it('lista conjuntos por dia e PC, do mais novo para o mais antigo; id inválido é recusado', async () => {
    const service = make()
    await service.runNow()
    now += BACKUP_DAILY_MS
    hashes.conversas = 'e'.repeat(64)
    await service.runNow()
    const list = await service.list()
    expect(list.sets.map((set) => set.id)).toEqual(['2026-12-04_PC-TESTE', '2026-12-03_PC-TESTE'])
    expect(list.sets[1].files.map((file) => file.archive)).toEqual(['conversas', 'restante'])
    await expect(service.remove('../../x')).rejects.toThrow('Backup inválido')
  })

  it('boas-vindas só até ser marcada; o estado sobrevive a reabrir', async () => {
    const service = make()
    expect(await service.welcome()).toEqual({ show: true })
    await service.welcomeDone()
    const again = make()
    await again.init()
    expect(await again.welcome()).toEqual({ show: false })
  })

  it('estado corrompido vira estado vazio, sem exceção', async () => {
    mkdirSync(join(root, 'userData'), { recursive: true })
    writeFileSync(join(root, 'userData', 'backup-estado.json'), '{quebrado')
    const service = make()
    await service.init()
    expect((await service.status()).health).toBe('nunca')
    expect(logs.join('\n')).toContain('corrompido')
  })
})
