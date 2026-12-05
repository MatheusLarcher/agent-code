import { rm } from 'node:fs/promises'
import { BACKUP_RETENTION } from '../../../shared/backup'
import { BACKUP_ARCHIVES } from '../inventory'
import { retryBusy } from './busyRetry'
import { listBackupFiles, type BackupFileOnDisk } from './files'
import { sortKey } from './names'

/** Backups de antes da restauração guardados (conjuntos). */
export const SAFETY_RETENTION = 3

const newestFirst = (a: BackupFileOnDisk, b: BackupFileOnDisk): number =>
  sortKey(b).localeCompare(sortKey(a)) || b.modifiedAt - a.modifiedAt

/**
 * Os `BACKUP_RETENTION` mais recentes de CADA arquivo (conversas e restante em
 * separado), só deste computador e só os da rotina. Outros PCs e os de antes da
 * restauração ficam fora da conta. O mais novo nunca sai. Devolve os apagados.
 */
export async function applyRetention(dir: string, machine: string, keep = BACKUP_RETENTION): Promise<string[]> {
  const files = (await listBackupFiles(dir)).filter((file) => !file.beforeRestore && file.machine === machine)
  const removed: string[] = []
  for (const archive of BACKUP_ARCHIVES) {
    const mine = files.filter((file) => file.archive === archive).sort(newestFirst)
    for (const file of mine.slice(Math.max(1, keep))) {
      await retryBusy(() => rm(file.path, { force: true }))
      removed.push(file.name)
    }
  }
  return removed
}

/** Os `SAFETY_RETENTION` conjuntos de antes da restauração mais recentes (de qualquer PC: a pasta é local). */
export async function applySafetyRetention(dir: string, keep = SAFETY_RETENTION): Promise<string[]> {
  const files = (await listBackupFiles(dir)).filter((file) => file.beforeRestore)
  const sets = [...new Set(files.sort(newestFirst).map((file) => file.setId))]
  const drop = new Set(sets.slice(Math.max(1, keep)))
  const removed: string[] = []
  for (const file of files.filter((f) => drop.has(f.setId))) {
    await retryBusy(() => rm(file.path, { force: true }))
    removed.push(file.name)
  }
  return removed
}
