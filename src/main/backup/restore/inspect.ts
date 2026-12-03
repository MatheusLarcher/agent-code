import type { BackupGroupId, BackupInspectedFileDto, BackupInspectionDto } from '../../../shared/backup'
import type { BackupManifest } from '../manifest'
import { closeBackup, openBackup, openErrorOf, pairProblem } from './openArchive'
import type { InspectDeps } from './types'

/**
 * O que os arquivos escolhidos trazem, antes de restaurar: data, computador,
 * grupos e contagens. Só lê o manifesto (rápido); o conteúdo inteiro é
 * conferido na restauração.
 */

const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

function countsOf(manifest: BackupManifest): BackupInspectedFileDto['counts'] {
  const tables = manifest.database?.tables ?? {}
  const skills = new Set(
    manifest.items.filter((item) => item.type === 'skills').map((item) => item.path.split('/')[2]).filter(Boolean)
  )
  const counts: BackupInspectedFileDto['counts'] = {}
  if (tables['conversations'] !== undefined) counts.conversations = tables['conversations']
  if (tables['memory_entries'] !== undefined) counts.memories = tables['memory_entries']
  if (manifest.groups.includes('extras')) counts.skills = skills.size
  const attachments = manifest.items.filter((item) => item.type === 'anexos').length
  if (manifest.groups.includes('conversas')) counts.attachments = attachments
  return counts
}

export async function inspectBackupFiles(deps: InspectDeps, files: readonly string[], password?: string): Promise<BackupInspectionDto> {
  const out: BackupInspectionDto = { files: [], needsPassword: false, groups: [] }
  const manifests: BackupManifest[] = []
  for (const path of files) {
    const base: BackupInspectedFileDto = {
      path,
      name: nameOf(path),
      archive: null,
      encrypted: /\.acenc$/i.test(path),
      createdAt: null,
      machine: null,
      appVersion: null,
      groups: [],
      sizeBytes: 0,
      counts: {}
    }
    try {
      const opened = await openBackup(deps, path, password, { verify: false })
      await closeBackup(opened)
      const { manifest } = opened
      manifests.push(manifest)
      out.files.push({
        ...base,
        archive: manifest.archive,
        encrypted: opened.encrypted,
        createdAt: manifest.createdAt,
        machine: manifest.machine,
        appVersion: manifest.appVersion,
        groups: manifest.groups,
        sizeBytes: opened.sizeBytes,
        counts: countsOf(manifest)
      })
    } catch (error) {
      const problem = openErrorOf(error)
      if (problem.needsPassword) out.needsPassword = true
      out.files.push({ ...base, error: problem.message })
    }
  }
  const pair = pairProblem(manifests)
  if (pair) {
    const last = [...out.files].reverse().find((file) => !file.error)
    if (last) last.error = pair
    return { ...out, groups: [] }
  }
  const groups = new Set<BackupGroupId>()
  for (const file of out.files) if (!file.error) for (const group of file.groups) groups.add(group)
  out.groups = [...groups]
  return out
}
