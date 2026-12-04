import type { BackupGroup } from './inventory'
import { keysOfGroup, secretEncodingOf, type SecretEncoding } from './keyInventory'
import { stableJson } from './manifest'

/**
 * As chaves de configuração de um grupo (`chaves/<grupo>.json`).
 *
 * Segredo guardado cifrado pelo sistema só abre NESTE computador, então vai
 * decifrado para dentro do arquivo (que pode ter senha) e é cifrado de novo ao
 * restaurar. O que não decifra aqui não entra: vira aviso com o NOME da chave,
 * nunca com o valor.
 */

/** Abre o que o sistema cifrou (`safeStorage` em produção); `null` = não deu. */
export interface SecretCodec {
  decrypt(base64: string): string | null
}

export interface KeyEntry {
  /** O texto JSON do valor, em claro. */
  value: string
  /** O valor estava cifrado pelo sistema: quem restaura cifra de novo. */
  secret?: true
}

export interface CollectedKeys {
  /** `{ "<chave>": { value, secret? } }`, chaves em ordem alfabética. */
  data: Buffer
  count: number
  avisos: string[]
}

/** Em qual campo do JSON guardado está o texto cifrado, por tipo de segredo. */
const CIPHER_FIELD: Record<SecretEncoding, string> = { config: 'safeStorage', codex: 'enc' }

function cipherOf(raw: string, encoding: SecretEncoding): string | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    const cipher = (parsed as Record<string, unknown>)[CIPHER_FIELD[encoding]]
    return typeof cipher === 'string' && cipher ? cipher : null
  } catch {
    return null
  }
}

function decryptJson(secrets: SecretCodec, cipher: string): string | null {
  try {
    const clear = secrets.decrypt(cipher)
    if (clear === null) return null
    JSON.parse(clear)
    return clear
  } catch {
    return null
  }
}

export async function collectKeys(
  group: BackupGroup,
  readKey: (key: string) => Promise<string | null>,
  secrets: SecretCodec
): Promise<CollectedKeys> {
  const entries: Record<string, KeyEntry> = {}
  const avisos: string[] = []
  for (const key of keysOfGroup(group)) {
    const raw = await readKey(key)
    if (raw === null) continue
    const encoding = secretEncodingOf(key)
    if (encoding === null) {
      entries[key] = { value: raw }
      continue
    }
    const cipher = cipherOf(raw, encoding)
    if (cipher === null) {
      // Campo sensível da configuração guardado em claro (vazio, por exemplo): vai como está.
      if (encoding === 'config') entries[key] = { value: raw }
      else avisos.push(`A chave "${key}" está num formato que este app não reconhece e ficou fora do backup.`)
      continue
    }
    const clear = decryptJson(secrets, cipher)
    if (clear === null) avisos.push(`A chave "${key}" não pôde ser aberta neste computador e ficou fora do backup.`)
    else entries[key] = { value: clear, secret: true }
  }
  return { data: Buffer.from(`${stableJson(entries)}\n`, 'utf8'), count: Object.keys(entries).length, avisos }
}
