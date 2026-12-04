import { timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { BackupPasswordResult, BackupPasswordStatus } from '../../shared/backupPassword'
import { loadConfig } from '../config'
import { getCacheInfo } from '../store'
import type { MemoryRepository } from '../persistence/types'
import { MemoryService } from './memoryService'
import { SecretVault, VAULT_FILENAME, type SecretMetadata } from './secretVault'
import { createVaultCipher, type VaultCipher } from './vaultKey'
import { dropWrappedMirror, mirrorVaultToDatabase, restoreVaultFromDatabase, VAULT_MIRROR_KEY, type VaultRestore } from './vaultMirror'
import { deriveKeyAsync, forgetLocalKey, isWrapped, loadLocalKey, MIN_PASSPHRASE_CHARS, saveLocalKey, unwrapEnvelope, wrappedSalt, type LocalSeal, type PassphraseKey } from './vaultPassphrase'
import { readPersistedKv } from '../persistence/kvFacade'
import type { SecretSink } from './memorySecrets'

/**
 * Process-wide handles for the memory service and the secret vault, following
 * the same shape as `kvFacade`: the lifecycle publishes the active repository
 * here on every backend transition, so a session never keeps writing through a
 * repository that was replaced or went offline.
 *
 * The vault is deliberately NOT rebound by backend transitions: it is a
 * device-local encrypted file, outside the KV that syncs to PostgreSQL.
 */
let service: MemoryService | null = null
let vault: SecretVault | null = null
let memoriesDir: string | null = null
let cipher: VaultCipher | null = null
let vaultDir: string | null = null
/** Frase-senha do cofre (vaultPassphrase.ts): o banco está na nuvem? e o selo local da chave. */
let isCloud: () => Promise<boolean> = async () => false
let localSeal: LocalSeal | null = null
let passphraseKey: PassphraseKey | null = null
let pendingRestore = false
const LOCAL_KEY_FILENAME = 'frase.local'

export interface SecretVaultDeps {
  /**
   * Pasta do cofre. Fica DENTRO da pasta de dados, do lado do `agent-code.db` e
   * das memórias: é a unidade que o usuário move e faz backup, e é o que faz a
   * senha viajar junto em vez de ficar para trás numa migração.
   */
  directory: string
}

/** Live read of the user's switch. Checked per operation, never cached. */
export function secretVaultEnabled(): boolean {
  return loadConfig().secretVaultEnabled === true
}

/**
 * Called once at startup, before any session can ask for a secret.
 *
 * A criptografia usa uma chave própria guardada no MESMO arquivo dos segredos
 * (`vaultKey.ts`), não o `safeStorage` do sistema nem o banco: chave e texto
 * cifrado só valem em par, e separá-los é o que faz uma migração perder tudo.
 */
export function configureSecretVault(deps: SecretVaultDeps | null): void {
  vaultDir = deps?.directory ?? null
  // A chave mora no próprio arquivo do cofre, então o cifrador precisa saber
  // qual é o arquivo — e não há nada assíncrono para esperar no boot.
  cipher = vaultDir ? createVaultCipher(join(vaultDir, VAULT_FILENAME)) : null
  vault = null
}

/**
 * Called by the storage lifecycle on every bind/offline transition. The folder
 * is read here (not injected) because changing it restarts the app anyway.
 */
export function configureMemoryRuntime(repository: MemoryRepository | null, dir?: string): void {
  memoriesDir = dir ?? (repository ? getCacheInfo().memoriesDir : memoriesDir)
  service = repository && memoriesDir ? new MemoryService(repository, memoriesDir) : null
  if (service) adoptExistingMemories(service)
}

/**
 * Adopts .md files that exist on disk but not in the database.
 *
 * Sem isto, um acervo já existente fica invisível ao banco até um agente por
 * acaso chamar memory_propose — a única outra porta que chega ao reconcile. Era
 * o caso de um usuário real com 162 memórias: os arquivos estavam lá, o banco
 * vazio, e MEMORY.md sem dono definido. Vale para toda máquina nova e para toda
 * troca de backend, não só para a primeira instalação.
 *
 * Deliberadamente não bloqueia o boot e nunca o derruba: importar memória é
 * recuperável na próxima passada, abrir o app não. `reconcile` é idempotente
 * (a 2ª passada importa 0) e serializado dentro do serviço, então rodar aqui não
 * corre com um propose que chegue em seguida.
 */
function adoptExistingMemories(current: MemoryService): void {
  void current
    .reconcile()
    .then((summary) => {
      if (summary.imported) console.log(`[memory] ${summary.imported} memória(s) adotada(s) do disco`)
      for (const conflict of summary.conflicts) {
        console.warn(`[memory] ${conflict.relPath}: ${conflict.reason}`)
      }
    })
    .catch((error) => {
      // Só registra: o acervo em disco continua intacto e a próxima chamada tenta de novo.
      console.error(`[memory] adoção do acervo falhou: ${error instanceof Error ? error.message : String(error)}`)
    })
}

export function memoryService(): MemoryService | null {
  return service
}

export function memoryRoot(): string | null {
  return memoriesDir
}

/**
 * Built lazily so a device without OS encryption only fails when the vault is
 * actually used, instead of blocking startup.
 */
function activeVault(): SecretVault | null {
  if (!vaultDir || !cipher) return null
  const active = cipher
  if (!vault) {
    vault = new SecretVault({
      directory: vaultDir,
      enabled: secretVaultEnabled,
      secureStorage: active,
      keyMaterial: () => active.keyMaterial()
    })
  }
  return vault
}

/** Caminho do arquivo do cofre, quando há um configurado. */
function vaultFile(): string | null {
  return vaultDir ? join(vaultDir, VAULT_FILENAME) : null
}

/**
 * Reconstrói o cofre a partir do espelho no banco quando o arquivo falta.
 * Chamado na inicialização, DEPOIS do banco: é o caminho de quem migrou
 * levando só o `agent-code.db`.
 */
export async function restoreVault(): Promise<VaultRestore> {
  const file = vaultFile()
  if (!file) return 'failed'
  const key = currentPassphraseKey()
  const result = await restoreVaultFromDatabase(file, key?.key ?? null)
  pendingRestore = result === 'needs-passphrase'
  // Também limpa um espelho antigo em claro se o banco agora é a nuvem (D18).
  if (result !== 'needs-passphrase') await mirror()
  return result
}

/** Reespelha o cofre no banco. Toda gravação passa por aqui. */
async function mirror(): Promise<void> {
  const file = vaultFile()
  if (file) await mirrorVaultToDatabase(file, { cloud: await isCloud().catch(() => true), key: currentPassphraseKey() })
}

/** Liga a frase-senha: o main diz como saber se o banco é a nuvem e como selar a chave neste PC. */
export function configureVaultPassphrase(deps: { isCloud: () => Promise<boolean>; seal: LocalSeal | null }): void {
  isCloud = deps.isCloud
  localSeal = deps.seal
  passphraseKey = null
}

function currentPassphraseKey(): PassphraseKey | null {
  if (!passphraseKey && vaultDir && localSeal) passphraseKey = loadLocalKey(join(vaultDir, LOCAL_KEY_FILENAME), localSeal)
  return passphraseKey
}

export interface VaultPassphraseStatus {
  /** Este PC já tem a frase-senha (guardada pelo sistema). */
  set: boolean
  /** O banco em uso é a nuvem. */
  cloud: boolean
  /** O cofre da nuvem está embrulhado e este PC ainda não tem a frase para abri-lo. */
  pendingRestore: boolean
}

export async function vaultPassphraseStatus(): Promise<VaultPassphraseStatus> {
  return { set: !!currentPassphraseKey(), cloud: await isCloud().catch(() => false), pendingRestore }
}

/**
 * Senha do backup = frase-senha do cofre (uma senha só, decisão do usuário).
 * Este PC guarda a chave que sai dela, selada pelo sistema: é o que deixa o
 * backup automático sair cifrado sem perguntar nada.
 */
const TOO_SHORT = `A senha do backup precisa de pelo menos ${MIN_PASSPHRASE_CHARS} caracteres.`
const WRONG_CURRENT = 'A senha atual está incorreta.'
const NO_SEAL = 'Este computador não consegue guardar a senha do backup com segurança (o cofre de senhas do sistema não está disponível). Sem isso o backup sai sem senha.'
const NOT_STORED = 'Não foi possível guardar a senha do backup neste computador. Nada foi alterado.'
const fail = (error: string): BackupPasswordResult => ({ ok: false, error })

/**
 * A chave (e o sal) da senha do backup guardados neste PC; `null` = sem senha, o
 * backup sai como `.zip` comum. Quem já tinha frase-senha do cofre já a tem aqui.
 */
export function backupKey(): PassphraseKey | null {
  return currentPassphraseKey()
}

export async function backupPasswordStatus(): Promise<BackupPasswordStatus> {
  return { ...(await vaultPassphraseStatus()), canStore: !!vaultDir && !!localSeal }
}

/** Definir, trocar e remover em fila: a derivação é assíncrona, e duas operações juntas se atropelariam. */
let passwordQueue: Promise<unknown> = Promise.resolve()
function serial<T>(run: () => Promise<T>): Promise<T> {
  const result = passwordQueue.then(run)
  passwordQueue = result.catch(() => undefined)
  return result
}

/** Sela e grava a chave neste PC. `false` = o sistema não selou ou o disco não gravou. */
function storeLocalKey(k: PassphraseKey): boolean {
  if (!vaultDir || !localSeal) return false
  try {
    // A pasta do cofre só nasce com o primeiro segredo; a senha pode vir antes.
    mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
    return saveLocalKey(join(vaultDir, LOCAL_KEY_FILENAME), k, localSeal)
  } catch {
    return false
  }
}

/** A senha digitada é a que este PC guarda? Deriva com o sal guardado e compara em tempo constante. */
async function matchesStored(password: string, stored: PassphraseKey): Promise<boolean> {
  const typed = await deriveKeyAsync(password, stored.salt)
  return typed.key.length === stored.key.length && timingSafeEqual(typed.key, stored.key)
}

/**
 * Define a senha quando este PC não tem uma — ou a digita em outro PC para abrir
 * o cofre que está no banco. Se o banco já tem um cofre embrulhado, a senha
 * precisa abrir ESSE cofre: usa o sal dele e confere.
 */
export function setBackupPassword(password: string): Promise<BackupPasswordResult> {
  return serial(async () => {
    if (!vaultDir) return fail('A pasta de dados não está disponível neste computador.')
    // Com a restauração pendente a chave guardada (se houver) não abre o cofre do
    // banco: digitar a senha certa é justamente o que resolve.
    if (currentPassphraseKey() && !pendingRestore) return fail('Este computador já tem uma senha do backup. Para mudar, use a troca de senha.')
    if (password.trim().length < MIN_PASSPHRASE_CHARS) return fail(TOO_SHORT)
    // Sem o selo do sistema a senha não fica guardada. Só vale seguir para abrir
    // o cofre do banco, que precisa da chave uma vez só.
    if (!localSeal && !pendingRestore) return fail(NO_SEAL)
    const stored = await readPersistedKv(VAULT_MIRROR_KEY).catch(() => null)
    const salt = stored && isWrapped(stored) ? wrappedSalt(stored) : null
    const k = await deriveKeyAsync(password, salt ?? undefined)
    if (stored && salt && !unwrapEnvelope(stored, k.key)) return fail('Essa senha não abre as chaves que estão guardadas no banco.')
    if (localSeal && !storeLocalKey(k)) return fail(NOT_STORED)
    passphraseKey = k
    if (pendingRestore) await restoreVault()
    else await mirror()
    return { ok: true }
  })
}

/** O nome antigo, que a tela da frase-senha do cofre ainda chama. */
export const setVaultPassphrase = setBackupPassword

/**
 * Troca a senha: sal novo, chave nova selada neste PC e o espelho do cofre
 * re-embrulhado no banco. Backups já feitos continuam abrindo com a senha
 * ANTIGA — o sal de cada um está no cabeçalho do próprio arquivo.
 */
export function changeBackupPassword(current: string, next: string): Promise<BackupPasswordResult> {
  return serial(async () => {
    const stored = currentPassphraseKey()
    if (!stored) return fail('Este computador ainda não tem uma senha do backup.')
    // Trocar agora embrulharia por cima de um cofre que este PC nunca abriu.
    if (pendingRestore) return fail('As chaves guardadas no banco ainda não foram abertas neste computador. Digite a senha atual para abri-las antes de trocar a senha do backup.')
    if (!localSeal) return fail(NO_SEAL)
    if (next.trim().length < MIN_PASSPHRASE_CHARS) return fail(TOO_SHORT)
    if (!(await matchesStored(current, stored))) return fail(WRONG_CURRENT)
    const k = await deriveKeyAsync(next)
    // Só troca a chave em uso depois de gravada: se o selo falhar, a antiga segue valendo.
    if (!storeLocalKey(k)) return fail(NOT_STORED)
    passphraseKey = k
    await mirror()
    return { ok: true }
  })
}

/**
 * Remove a senha: o backup volta a sair como `.zip` comum. Banco local: o
 * espelho do cofre volta a ser gravado sem embrulho. Nuvem: sem senha a chave do
 * cofre não pode ficar no banco (D18) — a cópia embrulhada por esta senha é
 * apagada e o cofre fica só neste PC.
 */
export function removeBackupPassword(current: string): Promise<BackupPasswordResult> {
  return serial(async () => {
    const stored = currentPassphraseKey()
    if (!vaultDir || !stored) return fail('Este computador não tem uma senha do backup para remover.')
    if (!(await matchesStored(current, stored))) return fail(WRONG_CURRENT)
    try {
      // Só com o arquivo do cofre em disco: sem ele o espelho é a única cópia das chaves.
      const file = vaultFile()
      if (file && existsSync(file) && (await isCloud().catch(() => true))) await dropWrappedMirror(stored.key)
    } catch {
      // Antes de esquecer a chave, para a senha não sumir daqui com a cópia ainda no banco.
      return fail('Não foi possível apagar do banco a cópia das chaves protegida por esta senha. Confira a conexão e tente de novo.')
    }
    try {
      forgetLocalKey(join(vaultDir, LOCAL_KEY_FILENAME))
    } catch {
      // A senha continua valendo: devolve ao banco a cópia que acabou de sair.
      await mirror()
      return fail('Não foi possível apagar a senha do backup deste computador.')
    }
    passphraseKey = null
    await mirror()
    return { ok: true }
  })
}

/** The narrow slice `sanitizeProposal` needs. Null when unavailable on this device. */
export function secretSink(): SecretSink | null {
  const instance = activeVault()
  if (!instance) return null
  return {
    enabled: secretVaultEnabled,
    put: async (name, value) => {
      const metadata = await instance.put(name, value)
      // Espelha DEPOIS de o arquivo estar gravado: o espelho nunca vai à frente
      // do que de fato existe em disco.
      await mirror()
      return metadata
    }
  }
}

/**
 * Returns the ACTUAL plaintext to an authorized caller — the model needs the
 * real value to use the credential. Encryption protects storage at rest; it
 * cannot unsay a value already sent to a provider's context.
 */
export async function readSecret(name: string): Promise<string | null> {
  const instance = activeVault()
  if (!instance || !secretVaultEnabled()) return null
  return instance.get(name)
}

/** Ação explícita do usuário no PC (olho). Não depende da autorização para
 *  enviar senhas ao modelo e nunca usa o valor capturado numa sessão antiga. */
export async function readSecretForReveal(name: string): Promise<string | null> {
  if (typeof name !== 'string' || !name.trim()) return null
  try { return await activeVault()?.get(name) ?? null } catch { return null }
}

/**
 * Todas as senhas em texto puro, para irem no prompt — SÓ com o interruptor
 * ligado. É o pedido explícito do usuário: o modelo precisa da senha real para
 * usá-la, e um interruptor desligado é o que garante que ela não sai do disco.
 *
 * Devolve lista vazia (nunca lança) quando desligado, sem cofre ou se a leitura
 * falhar: uma senha ausente degrada o turno, mas não pode impedir o envio.
 */
export async function readSecretsForPrompt(): Promise<Array<{ name: string; value: string }>> {
  const instance = activeVault()
  if (!instance || !secretVaultEnabled()) return []
  try {
    const out: Array<{ name: string; value: string }> = []
    for (const item of await instance.listMetadataForManagement()) {
      const value = await instance.get(item.name)
      if (value !== null) out.push({ name: item.name, value })
    }
    return out
  } catch {
    return []
  }
}

/** Names and dates only — never a value. For the settings screen. */
export async function listSecretMetadata(): Promise<SecretMetadata[]> {
  const instance = activeVault()
  return instance ? instance.listMetadataForManagement() : []
}

/** Explicit user action in the settings screen; never called when disabling. */
export async function deleteSecret(name: string): Promise<boolean> {
  const instance = activeVault()
  if (!instance) return false
  const removed = await instance.deleteForManagement(name)
  // Sem isto, o espelho ressuscitaria a senha apagada na próxima restauração.
  if (removed) await mirror()
  return removed
}
