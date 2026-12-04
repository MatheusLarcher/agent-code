import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'

/**
 * O estado da rotina de backup (`<userData>/backup-estado.json`). Gravação
 * atômica (temporário + rename); leitura validada — arquivo ausente ou
 * corrompido vira estado vazio e uma linha de log, nunca uma exceção: perder
 * este arquivo só faz o próximo backup regravar os dois arquivos.
 */

const Iso = z.string().min(1).max(64)

const FileRecord = z.object({
  name: z.string().min(1).max(260),
  sizeBytes: z.number().int().min(0),
  at: Iso,
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  encrypted: z.boolean()
})

const Pending = z.object({
  id: z.string().min(1).max(200),
  kind: z.enum(['mcp', 'plugin', 'segredo', 'login']),
  name: z.string().max(500),
  origin: z.string().max(500),
  command: z.string().max(2000)
})

export const PendingList = z.array(Pending).max(500)

const StateSchema = z.object({
  version: z.literal(1),
  /** A pasta escolhida pelo usuário; null = a padrão em Documentos. */
  chosenDir: z.string().min(1).max(1024).nullable().default(null),
  /** A escolhida estava inacessível no último backup: ele foi para a padrão. */
  fallback: z.boolean().default(false),
  snoozedUntil: Iso.nullable().default(null),
  lastSuccessAt: Iso.nullable().default(null),
  lastAttemptAt: Iso.nullable().default(null),
  lastError: z.object({ at: Iso, message: z.string().max(2000) }).nullable().default(null),
  lastIdleBackupAt: Iso.nullable().default(null),
  /** Impressão digital dos dados no início do último backup bom. */
  lastFingerprint: z.string().max(500).nullable().default(null),
  files: z.object({ conversas: FileRecord.optional(), restante: FileRecord.optional() }).default({}),
  pending: PendingList.default([]),
  welcomeDone: z.boolean().default(false)
})

export type BackupState = z.infer<typeof StateSchema>
export type BackupFileRecord = z.infer<typeof FileRecord>

export const emptyState = (): BackupState => StateSchema.parse({ version: 1 })

export async function loadState(file: string, log: (line: string) => void): Promise<BackupState> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log(`backup: estado ilegível (${(error as Error).message}); começando do zero`)
    return emptyState()
  }
  try {
    const parsed = StateSchema.safeParse(JSON.parse(text))
    if (parsed.success) return parsed.data
    log('backup: estado com formato inválido; começando do zero')
  } catch {
    log('backup: estado corrompido; começando do zero')
  }
  return emptyState()
}

export async function saveState(file: string, state: BackupState): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(state, null, 2), 'utf8')
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}
