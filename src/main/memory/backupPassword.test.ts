// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Banco falso, compartilhado entre os "PCs" do teste (é o que a nuvem faz).
const db = new Map<string, string>()
let dbDown = false
vi.mock('../persistence/kvFacade', () => ({
  readPersistedKv: async (key: string) => db.get(key) ?? null,
  writePersistedKv: async (key: string, value: string) => {
    if (dbDown) throw new Error('Storage autoritativo offline.')
    db.set(key, value)
  }
}))
vi.mock('../store', () => ({ getCacheInfo: () => ({ memoriesDir: '' }) }))
vi.mock('../config', () => ({ loadConfig: () => ({ secretVaultEnabled: true }) }))

import {
  backupKey,
  backupPasswordStatus,
  changeBackupPassword,
  configureSecretVault,
  configureVaultPassphrase,
  readSecretForReveal,
  removeBackupPassword,
  restoreVault,
  secretSink,
  setBackupPassword,
  setVaultPassphrase
} from './memoryRuntime'
import { VAULT_FILENAME } from './secretVault'
import { VAULT_MIRROR_KEY } from './vaultMirror'
import { deriveKey, isWrapped, saveLocalKey, unwrapEnvelope, wrapEnvelope, type LocalSeal } from './vaultPassphrase'

const SENHA = 'senha-do-backup-original'
const NOVA = 'senha-do-backup-trocada'

/** Selo do sistema de mentira: reversível, mas o texto selado não mostra o conteúdo. */
const seal: LocalSeal = {
  seal: (text) => `selado:${Buffer.from(text, 'utf8').toString('hex')}`,
  open: (text) => (text.startsWith('selado:') ? Buffer.from(text.slice(7), 'hex').toString('utf8') : null)
}

const roots: string[] = []
beforeEach(() => {
  db.clear()
  dbDown = false
})
afterEach(() => {
  configureSecretVault(null)
  configureVaultPassphrase({ isCloud: async () => false, seal: null })
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** Um PC = uma pasta de dados nova. `boot` liga o runtime nela, como a abertura do app. */
function pc(): { dir: string; vaultFile: string; keyFile: string; boot(opts?: { cloud?: boolean; seal?: LocalSeal | null }): Promise<void> } {
  const root = mkdtempSync(join(tmpdir(), 'agent-code-senha-backup-'))
  roots.push(root)
  const dir = join(root, 'vault')
  return {
    dir,
    vaultFile: join(dir, VAULT_FILENAME),
    keyFile: join(dir, 'frase.local'),
    boot: async (opts = {}) => {
      configureSecretVault({ directory: dir })
      configureVaultPassphrase({ isCloud: async () => opts.cloud === true, seal: opts.seal === undefined ? seal : opts.seal })
      await restoreVault()
    }
  }
}

const mirror = (): string => db.get(VAULT_MIRROR_KEY) ?? ''

describe('senha do backup — definir', () => {
  it('sem senha: nada guardado, e o backup sairia sem cifra', async () => {
    await pc().boot()
    expect(await backupPasswordStatus()).toEqual({ set: false, canStore: true, cloud: false, pendingRestore: false })
    expect(backupKey()).toBeNull()
  })

  it('recusa menos de 12 caracteres, falando em "senha do backup"', async () => {
    const a = pc()
    await a.boot()
    const result = await setBackupPassword('curta')
    expect(result).toEqual({ ok: false, error: 'A senha do backup precisa de pelo menos 12 caracteres.' })
    expect(backupKey()).toBeNull()
    expect(existsSync(a.keyFile)).toBe(false)
  })

  it('define, guarda a chave selada neste PC e embrulha o espelho do cofre', async () => {
    const a = pc()
    await a.boot()
    // A senha vem ANTES do primeiro segredo: a pasta do cofre ainda nem existe.
    expect(existsSync(a.dir)).toBe(false)
    expect(await setBackupPassword(SENHA)).toEqual({ ok: true })
    expect((await backupPasswordStatus()).set).toBe(true)
    const key = backupKey()!
    expect(key.key).toHaveLength(32)
    // A mesma chave que a senha digitada dá com o sal guardado: é o que abre o backup depois.
    expect(deriveKey(SENHA, key.salt).key.equals(key.key)).toBe(true)
    // No disco só a chave selada — nem a senha nem a chave em claro.
    const stored = readFileSync(a.keyFile, 'utf8')
    expect(stored.startsWith('selado:')).toBe(true)
    expect(stored).not.toContain(SENHA)
    expect(stored).not.toContain(key.key.toString('base64'))
    expect(readdirSync(a.dir)).toEqual(['frase.local'])

    await secretSink()!.put('vps', 'senha-da-vps')
    expect(isWrapped(mirror())).toBe(true)
    expect(unwrapEnvelope(mirror(), key.key)).toBe(readFileSync(a.vaultFile, 'utf8'))
  })

  it('quem já tem senha não a redefine sem passar pela troca', async () => {
    await pc().boot()
    await setBackupPassword(SENHA)
    const before = backupKey()!
    const result = await setBackupPassword(NOVA)
    expect(result.ok).toBe(false)
    expect(backupKey()!.key.equals(before.key)).toBe(true)
    // O nome antigo, usado pela tela da frase-senha do cofre, é a mesma operação.
    expect(setVaultPassphrase).toBe(setBackupPassword)
  })

  it('migração: quem já tinha a frase-senha do cofre tem a chave do backup sem digitar nada', async () => {
    const a = pc()
    // O que a versão anterior deixou no disco: só o frase.local selado.
    mkdirSync(a.dir, { recursive: true })
    const antiga = deriveKey('frase-senha-antiga-do-cofre')
    saveLocalKey(a.keyFile, antiga, seal)
    await a.boot()
    expect(backupKey()).toEqual(antiga)
    expect(await backupPasswordStatus()).toMatchObject({ set: true, canStore: true })
  })
})

describe('senha do backup — trocar', () => {
  it('senha atual errada: nada muda', async () => {
    const a = pc()
    await a.boot()
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const before = backupKey()!
    const wrapped = mirror()
    expect(await changeBackupPassword('nao-e-a-senha-atual', NOVA)).toEqual({ ok: false, error: 'A senha atual está incorreta.' })
    expect(backupKey()!.key.equals(before.key)).toBe(true)
    expect(mirror()).toBe(wrapped)
  })

  it('senha nova curta é recusada antes de qualquer coisa', async () => {
    await pc().boot()
    await setBackupPassword(SENHA)
    const before = backupKey()!
    expect(await changeBackupPassword(SENHA, 'curta')).toEqual({ ok: false, error: 'A senha do backup precisa de pelo menos 12 caracteres.' })
    expect(backupKey()!.key.equals(before.key)).toBe(true)
  })

  it('sem senha definida não há o que trocar', async () => {
    await pc().boot()
    expect((await changeBackupPassword(SENHA, NOVA)).ok).toBe(false)
    expect(backupKey()).toBeNull()
  })

  it('troca: sal novo, chave nova selada e o espelho do cofre re-embrulhado', async () => {
    const a = pc()
    await a.boot()
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const before = backupKey()!

    expect(await changeBackupPassword(SENHA, NOVA)).toEqual({ ok: true })
    const after = backupKey()!
    expect(after.salt).not.toBe(before.salt)
    expect(after.key.equals(before.key)).toBe(false)
    expect(deriveKey(NOVA, after.salt).key.equals(after.key)).toBe(true)
    // O espelho abre com a chave nova e não abre mais com a antiga.
    expect(unwrapEnvelope(mirror(), after.key)).toBe(readFileSync(a.vaultFile, 'utf8'))
    expect(unwrapEnvelope(mirror(), before.key)).toBeNull()

    // Depois de reabrir o app, a chave que vem do disco é a nova.
    await a.boot()
    expect(backupKey()).toEqual(after)
    // E a senha antiga não vale mais como "atual".
    expect((await changeBackupPassword(SENHA, 'mais-uma-senha-longa')).ok).toBe(false)
  })

  it('recusa trocar com o cofre do banco pendente de restauração; a senha certa resolve', async () => {
    const a = pc()
    await a.boot({ cloud: true })
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const daNuvem = backupKey()!

    // Outro PC, mesmo banco: sem o arquivo do cofre e com uma chave local que não abre o espelho.
    const b = pc()
    mkdirSync(b.dir, { recursive: true })
    saveLocalKey(b.keyFile, deriveKey('senha-velha-deste-outro-pc'), seal)
    await b.boot({ cloud: true })
    expect(await backupPasswordStatus()).toEqual({ set: true, canStore: true, cloud: true, pendingRestore: true })

    const wrapped = mirror()
    const result = await changeBackupPassword('senha-velha-deste-outro-pc', NOVA)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('ainda não foram abertas')
    expect(mirror()).toBe(wrapped)

    expect((await setBackupPassword('senha-que-nao-abre-nada'))).toEqual({ ok: false, error: 'Essa senha não abre as chaves que estão guardadas no banco.' })
    expect(await setBackupPassword(SENHA)).toEqual({ ok: true })
    expect((await backupPasswordStatus()).pendingRestore).toBe(false)
    expect(backupKey()).toEqual(daNuvem)
    expect(await readSecretForReveal('vps')).toBe('senha-da-vps')
  })
})

describe('senha do backup — remover', () => {
  it('senha atual errada: a senha continua', async () => {
    const a = pc()
    await a.boot()
    await setBackupPassword(SENHA)
    expect(await removeBackupPassword('nao-e-a-senha-atual')).toEqual({ ok: false, error: 'A senha atual está incorreta.' })
    expect(backupKey()).not.toBeNull()
    expect(existsSync(a.keyFile)).toBe(true)
    expect((await removeBackupPassword(SENHA)).ok).toBe(true)
    // Já removida: não há o que remover de novo.
    expect((await removeBackupPassword(SENHA)).ok).toBe(false)
  })

  it('banco local: apaga a chave deste PC e o espelho volta a ir sem embrulho', async () => {
    const a = pc()
    await a.boot()
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    expect(isWrapped(mirror())).toBe(true)

    expect(await removeBackupPassword(SENHA)).toEqual({ ok: true })
    expect(backupKey()).toBeNull()
    expect(existsSync(a.keyFile)).toBe(false)
    expect((await backupPasswordStatus()).set).toBe(false)
    expect(mirror()).toBe(readFileSync(a.vaultFile, 'utf8'))
    // Reabrir o app não ressuscita a senha.
    await a.boot()
    expect(backupKey()).toBeNull()
    expect(await readSecretForReveal('vps')).toBe('senha-da-vps')
  })

  it('nuvem: sem senha o cofre fica só neste PC — a cópia embrulhada sai do banco', async () => {
    const a = pc()
    await a.boot({ cloud: true })
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    expect(isWrapped(mirror())).toBe(true)

    expect(await removeBackupPassword(SENHA)).toEqual({ ok: true })
    expect(backupKey()).toBeNull()
    expect(mirror()).toBe('')
    // O arquivo local segue valendo, e gravações novas não levam a chave para a nuvem.
    expect(await readSecretForReveal('vps')).toBe('senha-da-vps')
    await secretSink()!.put('outra', 'outra-senha')
    expect(mirror()).toBe('')
    // Um PC novo não é mandado digitar uma senha que não existe mais.
    const b = pc()
    await b.boot({ cloud: true })
    expect((await backupPasswordStatus()).pendingRestore).toBe(false)
  })

  it('nuvem: espelho embrulhado pela senha de OUTRO PC não é apagado', async () => {
    const a = pc()
    await a.boot({ cloud: true })
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const deOutroPc = wrapEnvelope(readFileSync(a.vaultFile, 'utf8'), deriveKey('senha-de-outro-computador'))
    db.set(VAULT_MIRROR_KEY, deOutroPc)

    expect(await removeBackupPassword(SENHA)).toEqual({ ok: true })
    expect(mirror()).toBe(deOutroPc)
  })

  it('nuvem com o banco fora: não remove a senha deixando a cópia para trás', async () => {
    const a = pc()
    await a.boot({ cloud: true })
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const wrapped = mirror()
    dbDown = true

    const result = await removeBackupPassword(SENHA)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('Não foi possível apagar do banco')
    expect(backupKey()).not.toBeNull()
    expect(existsSync(a.keyFile)).toBe(true)
    expect(mirror()).toBe(wrapped)
  })
})

describe('senha do backup — selo do sistema', () => {
  it('sem selo: avisa que não dá para guardar, em vez de fingir que salvou', async () => {
    const a = pc()
    await a.boot({ seal: null })
    expect(await backupPasswordStatus()).toEqual({ set: false, canStore: false, cloud: false, pendingRestore: false })
    const result = await setBackupPassword(SENHA)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('não consegue guardar a senha do backup')
    expect(backupKey()).toBeNull()
    expect(existsSync(a.keyFile)).toBe(false)
  })

  it('selo que falha ao definir: a operação falha e nada fica valendo', async () => {
    const a = pc()
    await a.boot({ seal: { seal: () => null, open: () => null } })
    expect(await setBackupPassword(SENHA)).toEqual({ ok: false, error: 'Não foi possível guardar a senha do backup neste computador. Nada foi alterado.' })
    expect(backupKey()).toBeNull()
    expect((await backupPasswordStatus()).set).toBe(false)
    expect(existsSync(a.keyFile)).toBe(false)
  })

  it('selo que falha ao trocar: a senha antiga continua valendo', async () => {
    const a = pc()
    await a.boot()
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')
    const before = backupKey()!
    const wrapped = mirror()
    const onDisk = readFileSync(a.keyFile, 'utf8')
    // O selo passa a abrir mas não selar (ex.: o chaveiro do sistema travou).
    configureVaultPassphrase({ isCloud: async () => false, seal: { seal: () => null, open: seal.open } })

    expect((await changeBackupPassword(SENHA, NOVA)).ok).toBe(false)
    expect(backupKey()).toEqual(before)
    expect(readFileSync(a.keyFile, 'utf8')).toBe(onDisk)
    expect(mirror()).toBe(wrapped)
  })

  it('sem selo, a senha ainda abre o cofre que está no banco (a chave vale só nesta sessão)', async () => {
    const a = pc()
    await a.boot({ cloud: true })
    await setBackupPassword(SENHA)
    await secretSink()!.put('vps', 'senha-da-vps')

    const b = pc()
    await b.boot({ cloud: true, seal: null })
    expect(await backupPasswordStatus()).toEqual({ set: false, canStore: false, cloud: true, pendingRestore: true })
    expect(await setBackupPassword(SENHA)).toEqual({ ok: true })
    expect(await readSecretForReveal('vps')).toBe('senha-da-vps')
    expect(existsSync(b.keyFile)).toBe(false)
  })
})
